package httphandling_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/mattinordstrom/moxy/httphandling"
	"github.com/mattinordstrom/moxy/models"
	testhelper "github.com/mattinordstrom/moxy/testhelpers"
)

func TestMaxFreezeFitsInWriteTimeout(t *testing.T) {
	t.Parallel()

	maxFreeze := time.Duration(httphandling.MaxFreezeTimeMS()) * time.Millisecond
	if maxFreeze < 2*time.Minute || maxFreeze >= time.Duration(httphandling.ServerWriteTimeout)*time.Second {
		t.Errorf("expected a max freeze of at least 2 minutes and below the write timeout, got %s", maxFreeze)
	}
}

func TestServerTimeouts(t *testing.T) {
	t.Parallel()

	server := httphandling.NewServer()

	if server.ReadTimeout < server.WriteTimeout {
		t.Errorf("expected request bodies to get as long as responses, got read %s and write %s", server.ReadTimeout, server.WriteTimeout)
	}

	if server.ReadHeaderTimeout <= 0 || server.ReadHeaderTimeout > 30*time.Second {
		t.Errorf("expected a short header timeout so slow clients can't hold connections, got %s", server.ReadHeaderTimeout)
	}
}

//nolint:paralleltest // swaps the global mock file
func TestFreezeLongerThanWriteTimeoutIsRejected(t *testing.T) {
	useMockdef(t, []models.Mock{{
		Active: true, Method: http.MethodGet, StatusCode: http.StatusOK, URLPart: "/api/freeze/toolong",
		FreezeTimeMS: httphandling.MaxFreezeTimeMS() + 1, Payload: json.RawMessage(`{"never":"sent"}`),
	}})

	start := time.Now()
	res := getMock(t, "/api/freeze/toolong")

	if res.Code != http.StatusInternalServerError || !strings.Contains(res.Body.String(), "freezetimems") {
		t.Errorf("expected 500 naming freezetimems, got %d %q", res.Code, res.Body.String())
	}

	if elapsed := time.Since(start); elapsed > time.Second {
		t.Errorf("expected the mock to fail without freezing, took %s", elapsed)
	}
}

//nolint:paralleltest // setupArchive swaps the global config
func TestSettingsIncludeMaxFreeze(t *testing.T) {
	setupArchive(t)

	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/moxyadminui/settings", nil)
	req.RemoteAddr = localRemote
	req.Host = adminHost

	var settings httphandling.Settings
	if err := json.Unmarshal(testhelper.GetRecorder(req).Body.Bytes(), &settings); err != nil {
		t.Fatal(err)
	}

	if settings.MaxFreezeTimeMS != httphandling.MaxFreezeTimeMS() {
		t.Errorf("expected maxFreezeTimeMs %d, got %d", httphandling.MaxFreezeTimeMS(), settings.MaxFreezeTimeMS)
	}
}
