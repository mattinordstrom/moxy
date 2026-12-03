package httphandling_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/mattinordstrom/moxy/config"
	"github.com/mattinordstrom/moxy/httphandling"
	"github.com/mattinordstrom/moxy/models"
	testhelper "github.com/mattinordstrom/moxy/testhelpers"
	"github.com/mattinordstrom/moxy/utils"
)

const (
	proxydefURL   = "/moxyadminui/proxydef"
	uiSettingsURL = "/moxyadminui/uisettings"
	settingsURL   = "/moxyadminui/settings"
)

// The admin API reads and writes the def files relative to the working directory, like moxy run from its repo.
func useAdminDir(t *testing.T) {
	t.Helper()

	t.Chdir(t.TempDir())

	if err := os.Mkdir("ui", 0o700); err != nil {
		t.Fatal(err)
	}

	writeFile(t, "mockdef.json", "[]")
	writeFile(t, "proxydef.json", "[]")
	writeFile(t, "ui/settings.json", `{"theme":"dark"}`)

	origMock, origProxy := utils.MockFile, utils.ProxyFile
	utils.MockFile, utils.ProxyFile = "mockdef.json", "proxydef.json"

	t.Cleanup(func() { utils.MockFile, utils.ProxyFile = origMock, origProxy })
}

func useAutoSort(t *testing.T, autoSort bool) {
	t.Helper()

	orig := config.AppConfig.Admin.AutoSortJSONKeys
	config.AppConfig.Admin.AutoSortJSONKeys = autoSort

	t.Cleanup(func() { config.AppConfig.Admin.AutoSortJSONKeys = orig })
}

func getAdmin(t *testing.T, path string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil)
	req.RemoteAddr = localRemote
	req.Host = adminHost

	return testhelper.GetRecorder(req)
}

func postAdmin(t *testing.T, path, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, path, strings.NewReader(body))
	req.RemoteAddr = localRemote
	req.Host = adminHost
	req.Header.Set(headerOrigin, "http://"+adminHost)
	req.Header.Set("Content-Type", jsonContentType)

	return testhelper.GetRecorder(req)
}

func readFile(t *testing.T, path string) string {
	t.Helper()

	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	return string(content)
}

//nolint:paralleltest // changes the working directory and global def files
func TestAdminMockdefSaveIsServedRightAway(t *testing.T) {
	for _, autoSort := range []bool{false, true} {
		t.Run(map[bool]string{false: "keep order", true: "auto sort"}[autoSort], func(t *testing.T) {
			useAdminDir(t)
			useAutoSort(t, autoSort)

			save := func(payload string) {
				t.Helper()

				body := `[{"urlpart":"/api/saved","method":"GET","statuscode":201,"active":true,"freezetimems":0,` +
					`"payload":` + payload + `,"payloadFromFile":""}]`
				if res := postAdmin(t, mockdefURL, body); res.Code != http.StatusOK {
					t.Fatalf("expected the save to succeed, got %d %q", res.Code, res.Body.String())
				}
			}

			save(`{"v":1}`)

			if res := getMock(t, "/api/saved"); res.Code != http.StatusCreated || res.Body.String() != `{"v":1}` {
				t.Fatalf("expected the saved mock, got %d %q", res.Code, res.Body.String())
			}

			save(`{"price":1.10,"v":2}`)

			if res := getMock(t, "/api/saved"); res.Body.String() != `{"price":1.10,"v":2}` {
				t.Errorf("expected the second save without waiting for the cache, got %q", res.Body.String())
			}

			res := getAdmin(t, mockdefURL)
			if res.Code != http.StatusOK || res.Body.String() != readFile(t, "mockdef.json") {
				t.Errorf("expected GET to return the file, got %d %q", res.Code, res.Body.String())
			}

			var mocks []models.Mock
			if err := json.Unmarshal(res.Body.Bytes(), &mocks); err != nil || len(mocks) != 1 || mocks[0].URLPart != "/api/saved" {
				t.Errorf("expected one saved mock, got %+v %v", mocks, err)
			}
		})
	}
}

//nolint:paralleltest // changes the working directory and global def files
func TestAdminProxydefRoundTrip(t *testing.T) {
	useAdminDir(t)

	target, seen := recordingUpstream(t, "target")
	body := `[{"active":true,"target":"` + target.URL + `","urlpart":"/api/saved-proxy","verbose":false}]`

	if res := postAdmin(t, proxydefURL, body); res.Code != http.StatusOK {
		t.Fatalf("expected the save to succeed, got %d %q", res.Code, res.Body.String())
	}

	getMock(t, "/api/saved-proxy")

	if got := nextSeen(t, seen); got.uri != "/api/saved-proxy" {
		t.Errorf("expected the saved proxy to be used, got %q", got.uri)
	}

	var proxies []models.Proxy
	if err := json.Unmarshal(getAdmin(t, proxydefURL).Body.Bytes(), &proxies); err != nil || len(proxies) != 1 || proxies[0].Target != target.URL {
		t.Errorf("expected GET to return the saved proxy, got %+v %v", proxies, err)
	}
}

//nolint:paralleltest // changes the working directory and global def files
func TestAdminRejectsInvalidJSONWithoutWriting(t *testing.T) {
	useAdminDir(t)
	useAutoSort(t, false)

	files := map[string]string{mockdefURL: "mockdef.json", proxydefURL: "proxydef.json", uiSettingsURL: "ui/settings.json"}

	for url, file := range files {
		before := readFile(t, file)

		for _, body := range []string{"not json", `[] []`, `[{"active": tru`} {
			if res := postAdmin(t, url, body); res.Code != http.StatusBadRequest {
				t.Errorf("%s %q: expected 400, got %d", url, body, res.Code)
			}
		}

		if after := readFile(t, file); after != before {
			t.Errorf("%s: expected %s untouched, got %q", url, file, after)
		}
	}

	if res := postAdmin(t, mockdefURL, `{"not":"a list"}`); res.Code != http.StatusBadRequest {
		t.Errorf("expected a mockdef that isn't a list to be rejected, got %d", res.Code)
	}
}

//nolint:paralleltest // changes the working directory and swaps the global config
func TestAdminRejectsDefsThatAreNotMocksOrProxies(t *testing.T) {
	useAdminDir(t)

	for _, autoSort := range []bool{false, true} {
		useAutoSort(t, autoSort)

		for url, body := range map[string]string{
			mockdefURL + " object":  `{}`,
			mockdefURL + " null":    " null\n",
			mockdefURL + " field":   `[{"statuscode":"ok"}]`,
			proxydefURL + " object": `{}`,
			proxydefURL + " field":  `[{"active":"yes"}]`,
		} {
			path, file := strings.Fields(url)[0], strings.TrimPrefix(strings.Fields(url)[0], "/moxyadminui/")+".json"
			before := readFile(t, file)

			if res := postAdmin(t, path, body); res.Code != http.StatusBadRequest {
				t.Errorf("auto-sort %v, %s %s: expected 400, got %d", autoSort, path, body, res.Code)
			}

			if after := readFile(t, file); after != before {
				t.Errorf("auto-sort %v, %s: expected %s untouched, got %q", autoSort, path, file, after)
			}
		}
	}

	if res := getMock(t, "/api/anything"); res.Code == http.StatusInternalServerError {
		t.Errorf("expected requests to keep working after rejected saves, got %d %q", res.Code, res.Body.String())
	}
}

//nolint:paralleltest // changes the working directory and swaps the global config
func TestAdminSaveWithoutAutoSortKeepsFieldsAndOrder(t *testing.T) {
	useAdminDir(t)
	useAutoSort(t, false)

	mocks := `[{"urlpart":"/api/x","method":"GET","active":true,"myNote":"keep me","payload":{"b":1,"a":"<&>"}}]`
	if res := postAdmin(t, mockdefURL, mocks); res.Code != http.StatusOK {
		t.Fatalf("expected the save to succeed, got %d %q", res.Code, res.Body.String())
	}

	want := "[\n  {\n    \"urlpart\": \"/api/x\",\n    \"method\": \"GET\",\n    \"active\": true,\n    \"myNote\": \"keep me\",\n" +
		"    \"payload\": {\n      \"b\": 1,\n      \"a\": \"<&>\"\n    }\n  }\n]"
	if got := readFile(t, "mockdef.json"); got != want {
		t.Errorf("expected fields, key order and text kept, got %q", got)
	}

	proxies := `[{"urlpart":"/api","target":"http://localhost:8080","extra":1}]`
	if res := postAdmin(t, proxydefURL, proxies); res.Code != http.StatusOK {
		t.Fatalf("expected the save to succeed, got %d %q", res.Code, res.Body.String())
	}

	if got := readFile(t, "proxydef.json"); !strings.Contains(got, "\"urlpart\": \"/api\",\n    \"target\"") || !strings.Contains(got, `"extra": 1`) {
		t.Errorf("expected proxy key order and unknown fields kept, got %q", got)
	}
}

//nolint:paralleltest // changes the working directory
func TestAdminUISettingsRoundTrip(t *testing.T) {
	useAdminDir(t)

	if res := getAdmin(t, uiSettingsURL); res.Code != http.StatusOK || res.Body.String() != `{"theme":"dark"}` {
		t.Errorf("expected the settings file, got %d %q", res.Code, res.Body.String())
	}

	if res := postAdmin(t, uiSettingsURL, `{"theme":"light","width":1.50}`); res.Code != http.StatusOK {
		t.Fatalf("expected the save to succeed, got %d %q", res.Code, res.Body.String())
	}

	if got, want := readFile(t, "ui/settings.json"), "{\n  \"theme\": \"light\",\n  \"width\": 1.50\n}"; got != want {
		t.Errorf("expected %q, got %q", want, got)
	}
}

//nolint:paralleltest // swaps the global archive path and default route
func TestAdminSettings(t *testing.T) {
	archive, _ := setupArchive(t)
	setDefaultRoute(t, "http://localhost:8099", true)

	res := getAdmin(t, settingsURL)
	if res.Code != http.StatusOK || res.Header().Get("Content-Type") != jsonContentType {
		t.Fatalf("expected JSON settings, got %d %q", res.Code, res.Body.String())
	}

	var settings httphandling.Settings
	if err := json.Unmarshal(res.Body.Bytes(), &settings); err != nil {
		t.Fatal(err)
	}

	if settings.DefaultRoute != "http://localhost:8099" || !settings.Insecure || settings.PayloadPath != archive ||
		!slices.Equal(settings.PayloadFiles, []string{"link", "ok.json"}) || settings.Version == "" {
		t.Errorf("unexpected settings %+v", settings)
	}

	empty := filepath.Join(archive, "empty")
	if err := os.Mkdir(empty, 0o700); err != nil {
		t.Fatal(err)
	}

	config.AppConfig.Defaults.PayloadArchivePath = empty

	if res := getAdmin(t, settingsURL); !strings.Contains(res.Body.String(), `"payloadFiles":[]`) {
		t.Errorf("expected an empty archive to list [] rather than null, got %q", res.Body.String())
	}

	config.AppConfig.Defaults.PayloadArchivePath = filepath.Join(archive, "missing")

	if res := getAdmin(t, settingsURL); res.Code != http.StatusInternalServerError {
		t.Errorf("expected 500 for a missing archive, got %d", res.Code)
	}
}

//nolint:paralleltest // swaps the global archive path and mock file
func TestPayloadFileSaveIsServedRightAway(t *testing.T) {
	archive, _ := setupArchive(t)
	file := filepath.Join(archive, "ok.json")

	usePayloadFromFile := true
	useMockdef(t, []models.Mock{{
		Active: true, Method: http.MethodGet, StatusCode: http.StatusOK, URLPart: "/api/fromfile",
		PayloadFromFile: file, UsePayloadFromFile: &usePayloadFromFile,
	}})

	if res := getMock(t, "/api/fromfile"); res.Body.String() != `{"ok":true}` {
		t.Fatalf("expected the archived payload, got %d %q", res.Code, res.Body.String())
	}

	if res := postPayloadFileContent(t, file, `{"ok":false}`); res.Code != http.StatusOK {
		t.Fatalf("expected the save to succeed, got %d %q", res.Code, res.Body.String())
	}

	if res := getMock(t, "/api/fromfile"); res.Body.String() != "{\n  \"ok\": false\n}" {
		t.Errorf("expected the saved payload without waiting for the cache, got %q", res.Body.String())
	}
}

func TestPayloadFileRelativePathIsInTheArchive(t *testing.T) {
	archive, _ := setupArchive(t)
	t.Chdir(t.TempDir())

	if res := postPayloadFileContent(t, "ok.json", `{"saved":1}`); res.Code != http.StatusOK {
		t.Fatalf("expected the save to succeed, got %d %q", res.Code, res.Body.String())
	}

	if got := readFile(t, filepath.Join(archive, "ok.json")); got != "{\n  \"saved\": 1\n}" {
		t.Errorf("expected the archive's ok.json to be written, got %q", got)
	}

	if _, err := os.Stat("ok.json"); !os.IsNotExist(err) {
		t.Errorf("expected nothing written to the working directory, got %v", err)
	}

	if res := getPayloadFile(t, "ok.json"); res.Body.String() != "{\n  \"saved\": 1\n}" {
		t.Errorf("expected GET to read the same file, got %q", res.Body.String())
	}
}

//nolint:paralleltest // swaps the global archive path
func TestPayloadFileRejectsBadRequests(t *testing.T) {
	archive, _ := setupArchive(t)
	file := filepath.Join(archive, "ok.json")

	if res := postPayloadFileContent(t, file, `{"broken"`); res.Code != http.StatusBadRequest {
		t.Errorf("expected invalid JSON to be rejected, got %d", res.Code)
	}

	if got := readFile(t, file); got != `{"ok":true}` {
		t.Errorf("expected ok.json untouched, got %q", got)
	}

	for _, path := range []string{payloadFileURL, payloadFileURL + "?file="} {
		if res := getAdmin(t, path); res.Code != http.StatusBadRequest {
			t.Errorf("%s: expected 400 without a file, got %d", path, res.Code)
		}
	}

	for _, file := range []string{"", archive, archive + "/"} {
		if res := postPayloadFileContent(t, file, `{}`); res.Code != http.StatusBadRequest {
			t.Errorf("POST file %q: expected 400, got %d %q", file, res.Code, res.Body.String())
		}
	}

	if res := getPayloadFile(t, "missing.json"); res.Code != http.StatusNotFound {
		t.Errorf("expected 404 for a missing payload file, got %d", res.Code)
	}
}
