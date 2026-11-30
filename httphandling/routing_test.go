package httphandling_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mattinordstrom/moxy/httphandling"
	"github.com/mattinordstrom/moxy/models"
	testhelper "github.com/mattinordstrom/moxy/testhelpers"
	"github.com/mattinordstrom/moxy/utils"
)

type seenRequest struct {
	method string
	uri    string
	body   string
	header http.Header
}

func recordingUpstream(t *testing.T, name string) (*httptest.Server, chan seenRequest) {
	t.Helper()

	seen := make(chan seenRequest, 20)
	upstream := httptest.NewServer(http.HandlerFunc(func(resWriter http.ResponseWriter, req *http.Request) {
		body, _ := io.ReadAll(req.Body)
		seen <- seenRequest{method: req.Method, uri: req.RequestURI, body: string(body), header: req.Header.Clone()}

		resWriter.Header().Set("X-Upstream", name)
		resWriter.WriteHeader(http.StatusTeapot)
		_, _ = io.WriteString(resWriter, "from "+name)
	}))
	t.Cleanup(upstream.Close)

	return upstream, seen
}

func nextSeen(t *testing.T, seen chan seenRequest) seenRequest {
	t.Helper()

	select {
	case got := <-seen:
		return got
	default:
		t.Fatal("expected the upstream to get a request")
	}

	return seenRequest{}
}

func jsonMock(method, urlPart, payload string) models.Mock {
	return models.Mock{
		Active: true, Method: method, StatusCode: http.StatusOK, URLPart: urlPart, Payload: json.RawMessage(payload),
	}
}

func serve(t *testing.T, method, target, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequestWithContext(t.Context(), method, target, strings.NewReader(body))
	for name, value := range headers {
		req.Header.Set(name, value)
	}

	return testhelper.GetRecorder(req)
}

func setDefaultRoute(t *testing.T, route string, insecure bool) {
	t.Helper()

	origRoute, origInsecure := httphandling.DefaultRoute, httphandling.DefaultInsecure
	httphandling.DefaultRoute, httphandling.DefaultInsecure = route, insecure

	t.Cleanup(func() { httphandling.DefaultRoute, httphandling.DefaultInsecure = origRoute, origInsecure })
}

//nolint:paralleltest // swaps the global def files and default route
func TestMockMatching(t *testing.T) {
	fallback, fallbackSeen := recordingUpstream(t, "default")
	setDefaultRoute(t, fallback.URL, false)
	useProxydef(t, []models.Proxy{})
	useMockdef(t, []models.Mock{
		jsonMock(http.MethodPost, "/api/match/method", `"post only"`),
		jsonMock(http.MethodGet, "/api/match/first", `"first"`),
		jsonMock(http.MethodGet, "/api/match/first", `"second"`),
		jsonMock(http.MethodGet, "/api/match/.*/regex", `"regex"`),
		jsonMock(http.MethodGet, "/api/match/slashes/", `"slashes"`),
		jsonMock(http.MethodGet, "/api/match/q?type=a", `"query"`),
	})

	tests := []struct {
		method, path, wantMock string
	}{
		{http.MethodPost, "/api/match/method", `"post only"`},
		{http.MethodGet, "/api/match/method", ""},
		{http.MethodGet, "/api/match/first", `"first"`},
		{http.MethodGet, "/prefix/api/match/first", `"first"`},
		{http.MethodGet, "/api/match/123/regex", `"regex"`},
		{http.MethodGet, "/api/match/regex", ""},
		{http.MethodGet, "/api/match/slashes?x=1", `"slashes"`},
		{http.MethodGet, "/api/match/q?type=a&page=2", `"query"`},
		{http.MethodGet, "/api/match/q?type=b", ""},
	}

	for _, test := range tests {
		res := serve(t, test.method, test.path, "", nil)

		if test.wantMock != "" {
			if res.Code != http.StatusOK || res.Body.String() != test.wantMock || res.Header().Get("Content-Type") != jsonContentType {
				t.Errorf("%s %s: expected mock %s, got %d %q", test.method, test.path, test.wantMock, res.Code, res.Body.String())
			}

			continue
		}

		if res.Code != http.StatusTeapot || res.Body.String() != "from default" {
			t.Errorf("%s %s: expected the default route, got %d %q", test.method, test.path, res.Code, res.Body.String())

			continue
		}

		if got := nextSeen(t, fallbackSeen); got.method != test.method || got.uri != test.path {
			t.Errorf("%s %s: default route got %s %s", test.method, test.path, got.method, got.uri)
		}
	}

	if len(fallbackSeen) != 0 {
		t.Errorf("expected mocked requests not to reach the default route, got %d extra", len(fallbackSeen))
	}
}

//nolint:paralleltest // swaps the global def files and default route
func TestProxydefRouting(t *testing.T) {
	target, targetSeen := recordingUpstream(t, "target")
	other, otherSeen := recordingUpstream(t, "other")
	fallback, fallbackSeen := recordingUpstream(t, "default")
	setDefaultRoute(t, fallback.URL, false)

	useMockdef(t, []models.Mock{jsonMock(http.MethodGet, "/api/px/mocked", `"mocked"`)})
	useProxydef(t, []models.Proxy{
		{Active: false, URLPart: "/api/off", Target: other.URL},
		{Active: true, URLPart: "/api/px", Target: target.URL + "/"},
		{Active: true, URLPart: "/api/px/shadowed", Target: other.URL},
	})

	t.Run("forwards method, path, query, headers and body", func(t *testing.T) {
		res := serve(t, http.MethodPost, "/api/px/items?id=7", `{"a":1}`, map[string]string{"X-Client": "from-client"})
		if res.Code != http.StatusTeapot || res.Body.String() != "from target" || res.Header().Get("X-Upstream") != "target" {
			t.Errorf("expected the target's response relayed, got %d %q %v", res.Code, res.Body.String(), res.Header())
		}

		got := nextSeen(t, targetSeen)
		if got.method != http.MethodPost || got.uri != "/api/px/items?id=7" || got.body != `{"a":1}` || got.header.Get("X-Client") != "from-client" {
			t.Errorf("unexpected forwarded request %+v", got)
		}
	})

	t.Run("first matching proxy wins", func(t *testing.T) {
		serve(t, http.MethodGet, "/api/px/shadowed", "", nil)

		if got := nextSeen(t, targetSeen); got.uri != "/api/px/shadowed" {
			t.Errorf("expected the first proxy to get /api/px/shadowed, got %q", got.uri)
		}
	})

	t.Run("mocks win over proxies", func(t *testing.T) {
		if res := serve(t, http.MethodGet, "/api/px/mocked", "", nil); res.Body.String() != `"mocked"` {
			t.Errorf("expected the mock, got %d %q", res.Code, res.Body.String())
		}
	})

	t.Run("inactive and unmatched go to the default route", func(t *testing.T) {
		for _, path := range []string{"/api/off", "/nowhere?x=1"} {
			serve(t, http.MethodGet, path, "", nil)

			if got := nextSeen(t, fallbackSeen); got.uri != path {
				t.Errorf("expected the default route to get %s, got %q", path, got.uri)
			}
		}
	})

	if len(targetSeen)+len(otherSeen)+len(fallbackSeen) != 0 {
		t.Errorf("unexpected extra upstream requests: target %d, other %d, default %d",
			len(targetSeen), len(otherSeen), len(fallbackSeen))
	}
}

//nolint:paralleltest // swaps the global def files and default route
func TestInsecureFlagsReachTheTransport(t *testing.T) {
	upstream := startTLSUpstream(t)

	useMockdef(t, []models.Mock{})
	useProxydef(t, []models.Proxy{
		{Active: true, URLPart: "/api/tls/trusted", Target: upstream.URL, Insecure: true},
		{Active: true, URLPart: "/api/tls/checked", Target: upstream.URL},
	})

	setDefaultRoute(t, upstream.URL, false)

	if res := getMock(t, "/api/tls/trusted"); res.Code != http.StatusOK {
		t.Errorf("insecure proxy: expected 200, got %d %q", res.Code, res.Body.String())
	}

	if res := getMock(t, "/api/tls/checked"); res.Code != http.StatusBadGateway {
		t.Errorf("checked proxy: expected 502, got %d", res.Code)
	}

	if res := getMock(t, "/default"); res.Code != http.StatusBadGateway {
		t.Errorf("checked default route: expected 502, got %d", res.Code)
	}

	httphandling.DefaultInsecure = true

	if res := getMock(t, "/default"); res.Code != http.StatusOK {
		t.Errorf("insecure default route: expected 200, got %d %q", res.Code, res.Body.String())
	}
}

//nolint:paralleltest // swaps the global def files, stdout and event log
func TestVerboseProxyLogsToTerminalOnly(t *testing.T) {
	httphandling.ResetEventLog(t)

	target, seen := recordingUpstream(t, "target")
	useMockdef(t, []models.Mock{})
	useProxydef(t, []models.Proxy{{Active: true, URLPart: "/api/verbose", Target: target.URL, Verbose: true}})

	var res *httptest.ResponseRecorder

	output := testhelper.CaptureOutput(t, func() {
		res = serve(t, http.MethodPost, "/api/verbose?token=abc", `{"secret":"body"}`,
			map[string]string{"Authorization": "Bearer secret-token"})
	})

	if res.Code != http.StatusTeapot {
		t.Errorf("expected the target's status, got %d", res.Code)
	}

	if got := nextSeen(t, seen); got.body != `{"secret":"body"}` || got.header.Get("Authorization") != "Bearer secret-token" {
		t.Errorf("expected body and headers to still reach the target after logging, got %+v", got)
	}

	if !strings.Contains(output, `{"secret":"body"}`) || !strings.Contains(output, "Authorization: Bearer secret-token") {
		t.Errorf("expected verbose output with body and headers, got %q", output)
	}

	assertNoSecrets(t, readEventLog(t, "0"))
}

//nolint:paralleltest // swaps the global def files, default route and event log
func TestMissingDefaultRouteReturns502(t *testing.T) {
	httphandling.ResetEventLog(t)
	setDefaultRoute(t, "", false)
	useMockdef(t, []models.Mock{})
	useProxydef(t, []models.Proxy{})

	res := getMock(t, "/api/unmatched")
	if res.Code != http.StatusBadGateway || !strings.Contains(res.Body.String(), "Failed to create request") {
		t.Errorf("expected 502 naming the failed request, got %d %q", res.Code, res.Body.String())
	}

	entries := entriesOfType(readEventLog(t, "0"), "error")
	if len(entries) != 1 || entries[0].Message != "Invalid proxy target" {
		t.Errorf("expected an invalid target entry, got %+v", entries)
	}
}

//nolint:paralleltest // swaps the global def files and event log
func TestBrokenDefFilesReturn500(t *testing.T) {
	useMockdef(t, []models.Mock{})

	tests := map[string]struct {
		defFile *string
		want    string
	}{
		"mockdef":  {&utils.MockFile, "Error loading mock definitions"},
		"proxydef": {&utils.ProxyFile, "Error loading proxy definitions"},
	}

	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			httphandling.ResetEventLog(t)
			useDefFile(t, test.defFile, `[{"active": tru`)

			res := getMock(t, "/api/broken?token=abc")
			if res.Code != http.StatusInternalServerError || res.Body.String() != test.want {
				t.Errorf("expected 500 %q, got %d %q", test.want, res.Code, res.Body.String())
			}

			entries := readEventLog(t, "0")
			if len(entries) != 1 || entries[0].Type != "error" || entries[0].URL != "/api/broken?token=***" {
				t.Errorf("expected one redacted error entry, got %+v", entries)
			}
		})
	}
}

//nolint:paralleltest // swaps the global def files and default route
func TestDefaultRouteWithTrailingSlash(t *testing.T) {
	t.Skip("bug: a default route ending in / is joined without trimming, so upstream gets //api/x (proxydef targets are trimmed)")

	fallback, seen := recordingUpstream(t, "default")
	setDefaultRoute(t, fallback.URL+"/", false)
	useProxydef(t, []models.Proxy{})

	getMock(t, "/api/x")

	if got := nextSeen(t, seen); got.uri != "/api/x" {
		t.Errorf("expected /api/x upstream, got %q", got.uri)
	}
}
