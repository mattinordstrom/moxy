package httphandling_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"mime"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/mattinordstrom/moxy/models"
	"github.com/mattinordstrom/moxy/utils"
)

const jsonContentType = "application/json"

func realPNG(t *testing.T) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	img.Set(1, 1, color.RGBA{R: 255, A: 255})

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}

	return buf.Bytes()
}

func useMockdef(t *testing.T, mocks []models.Mock) {
	t.Helper()

	useDefFile(t, &utils.MockFile, marshalDefs(t, mocks))
}

func useProxydef(t *testing.T, proxies []models.Proxy) {
	t.Helper()

	useDefFile(t, &utils.ProxyFile, marshalDefs(t, proxies))
}

func marshalDefs(t *testing.T, defs any) string {
	t.Helper()

	data, err := json.Marshal(defs)
	if err != nil {
		t.Fatal(err)
	}

	return string(data)
}

// Def files are read relative to the repo root, the parent of this package's working directory.
func useDefFile(t *testing.T, defFile *string, content string) {
	t.Helper()

	path := filepath.Join(t.TempDir(), "defs.json")
	writeFile(t, path, content)

	wd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}

	rel, err := filepath.Rel(filepath.Dir(wd), path)
	if err != nil {
		t.Fatal(err)
	}

	orig := *defFile
	*defFile = rel

	t.Cleanup(func() { *defFile = orig })
}

//nolint:paralleltest // swaps the global mock file
func TestPayloadFromFileContentType(t *testing.T) {
	dir := t.TempDir()
	pngBytes := realPNG(t)

	files := map[string][]byte{
		"image.png":     pngBytes,
		"feed.xml":      []byte(`<?xml version="1.0"?><feed><item>moxy</item></feed>`),
		"style.css":     []byte("body { color: red; }\n"),
		"payload.json":  []byte(`{"response":"from file"}`),
		"noext-json":    []byte(`{"response":"no extension"}`),
		"noext-text":    []byte("just some text"),
		"noext-picture": pngBytes,
	}

	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), content, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	usePayloadFromFile := true
	fileMock := func(urlpart, file string) models.Mock {
		return models.Mock{
			Active: true, Method: "GET", StatusCode: 200, URLPart: urlpart,
			PayloadFromFile: filepath.Join(dir, file), UsePayloadFromFile: &usePayloadFromFile,
		}
	}

	useMockdef(t, []models.Mock{
		fileMock("/ct/png", "image.png"),
		fileMock("/ct/xml", "feed.xml"),
		fileMock("/ct/css", "style.css"),
		fileMock("/ct/jsonfile", "payload.json"),
		fileMock("/ct/noext-json", "noext-json"),
		fileMock("/ct/noext-text", "noext-text"),
		fileMock("/ct/noext-picture", "noext-picture"),
		{Active: true, Method: "GET", StatusCode: 200, URLPart: "/ct/inline", Payload: json.RawMessage(`{"inline":true}`)},
	})

	tests := []struct {
		path      string
		wantTypes []string
		wantBody  []byte
	}{
		{"/ct/png", []string{"image/png"}, pngBytes},
		// System mime tables differ on which XML type they map .xml to
		{"/ct/xml", []string{"text/xml", "application/xml"}, files["feed.xml"]},
		{"/ct/css", []string{"text/css"}, files["style.css"]},
		{"/ct/jsonfile", []string{jsonContentType}, files["payload.json"]},
		{"/ct/noext-json", []string{jsonContentType}, files["noext-json"]},
		{"/ct/noext-text", []string{"text/plain"}, files["noext-text"]},
		{"/ct/noext-picture", []string{"image/png"}, pngBytes},
		{"/ct/inline", []string{jsonContentType}, []byte(`{"inline":true}`)},
	}

	for _, testCase := range tests {
		t.Run(testCase.path, func(t *testing.T) {
			res := getMock(t, testCase.path)
			if res.Code != 200 {
				t.Fatalf("expected 200, got %d %q", res.Code, res.Body.String())
			}

			mediaType, _, err := mime.ParseMediaType(res.Header().Get("Content-Type"))
			if err != nil || !slices.Contains(testCase.wantTypes, mediaType) {
				t.Errorf("expected Content-Type in %v, got %q", testCase.wantTypes, res.Header().Get("Content-Type"))
			}

			if !bytes.Equal(res.Body.Bytes(), testCase.wantBody) {
				t.Errorf("body changed on the way out: got %d bytes, want %d", res.Body.Len(), len(testCase.wantBody))
			}
		})
	}
}
