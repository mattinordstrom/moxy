package testhelper

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/mattinordstrom/moxy/httphandling"
	"github.com/mattinordstrom/moxy/utils"
)

func SetupTest(m *testing.M) {
	_, thisFile, _, ok := runtime.Caller(0)
	if !ok {
		panic("cannot locate the repo root for test fixtures")
	}

	repoRoot := filepath.Dir(filepath.Dir(thisFile))

	utils.MockFile = filepath.Join(repoRoot, "mockdef_test.json")
	utils.ProxyFile = filepath.Join(repoRoot, "proxydef_test.json")

	// Run the tests
	code := m.Run()

	os.Exit(code)
}

func CaptureOutput(t *testing.T, funct func()) string {
	t.Helper()

	// Save original stdout
	origStdout := os.Stdout

	// Create a pipe to capture output
	read, write, _ := os.Pipe()
	os.Stdout = write

	// Execute the function with arguments
	funct()

	// Close the pipe and restore stdout
	write.Close()
	os.Stdout = origStdout

	var buf bytes.Buffer
	if _, err := buf.ReadFrom(read); err != nil {
		t.Fatalf("Failed to read from buffer: %v", err)
	}

	return buf.String()
}

func PrintAssertError(t *testing.T, expected string, actual string, extraInfo string) {
	t.Helper()

	t.Error(utils.ColorRed + "\n" + extraInfo + "\n EXPECTED: " + expected + "\n ACTUAL: " + actual + utils.ColorReset)
}

func GetRecorder(req *http.Request) *httptest.ResponseRecorder {
	resRecorder := httptest.NewRecorder()
	handler := http.HandlerFunc(httphandling.HTTPHandler)
	handler.ServeHTTP(resRecorder, req)

	return resRecorder
}
