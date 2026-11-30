package utils_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/mattinordstrom/moxy/utils"
)

func writeTestFile(t *testing.T, path, content string) {
	t.Helper()

	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func readPayload(t *testing.T, path string) string {
	t.Helper()

	got, err := utils.GetJSONPayloadFromAbsolutePath(path)
	if err != nil {
		t.Fatal(err)
	}

	return string(got)
}

//nolint:paralleltest // swaps the global cache duration
func TestJSONCacheServesCachedUntilExpiredOrForgotten(t *testing.T) {
	path := filepath.Join(t.TempDir(), "payload.json")

	writeTestFile(t, path, `{"v":1}`)
	readPayload(t, path)
	writeTestFile(t, path, `{"v":2}`)

	if got := readPayload(t, path); got != `{"v":1}` {
		t.Errorf("expected the cached content within the TTL, got %q", got)
	}

	utils.ForgetCache()

	if got := readPayload(t, path); got != `{"v":2}` {
		t.Errorf("expected ForgetCache to make the next read hit the disk, got %q", got)
	}

	utils.SetCacheDuration(t, 20*time.Millisecond)
	writeTestFile(t, path, `{"v":3}`)
	time.Sleep(30 * time.Millisecond)

	if got := readPayload(t, path); got != `{"v":3}` {
		t.Errorf("expected a fresh read after the TTL, got %q", got)
	}
}

func useDefFile(t *testing.T, defFile *string, content string) {
	t.Helper()

	path := filepath.Join(t.TempDir(), "defs.json")
	writeTestFile(t, path, content)

	wd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}

	rel, err := filepath.Rel(wd, path)
	if err != nil {
		t.Fatal(err)
	}

	orig := *defFile
	*defFile = rel

	t.Cleanup(func() { *defFile = orig })
}

//nolint:paralleltest // swaps the global def files
func TestGetDefsJSON(t *testing.T) {
	useDefFile(t, &utils.MockFile, `[{"active":true,"method":"GET","urlpart":"/a","payload":{"x":1}}]`)
	useDefFile(t, &utils.ProxyFile, `[{"active":true,"target":"http://localhost:1","urlpart":"/b","insecure":true}]`)

	mocks, err := utils.GetMockJSON()
	if err != nil || len(mocks) != 1 || mocks[0].URLPart != "/a" || string(mocks[0].Payload) != `{"x":1}` {
		t.Errorf("unexpected mocks %+v %v", mocks, err)
	}

	proxies, err := utils.GetProxyJSON()
	if err != nil || len(proxies) != 1 || proxies[0].Target != "http://localhost:1" || !proxies[0].Insecure {
		t.Errorf("unexpected proxies %+v %v", proxies, err)
	}
}

//nolint:paralleltest // swaps the global def files
func TestGetDefsJSONErrorsNameTheFile(t *testing.T) {
	useDefFile(t, &utils.MockFile, `[{"active": tru`)

	if _, err := utils.GetMockJSON(); err == nil || !strings.Contains(err.Error(), utils.MockFile) {
		t.Errorf("expected an error naming %s, got %v", utils.MockFile, err)
	}

	orig := utils.ProxyFile
	utils.ProxyFile = "missing-proxydef.json"

	t.Cleanup(func() { utils.ProxyFile = orig })

	if _, err := utils.GetProxyJSON(); err == nil || !strings.Contains(err.Error(), "missing-proxydef.json") {
		t.Errorf("expected an error naming the missing file, got %v", err)
	}
}

func TestGetMockJSONInDirectoryNamedHTTPHandling(t *testing.T) {
	t.Skip("bug: getJSONResultBytes strips \"/httphandling\" from the working directory, so a checkout under e.g. ~/httphandling-tools/moxy can't find mockdef.json")

	dir := filepath.Join(t.TempDir(), "httphandling-tools")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}

	t.Chdir(dir)
	writeTestFile(t, "mockdef.json", "[]")

	orig := utils.MockFile
	utils.MockFile = "mockdef.json"

	t.Cleanup(func() { utils.MockFile = orig })

	if _, err := utils.GetMockJSON(); err != nil {
		t.Errorf("expected mockdef.json in the working directory to be read, got %v", err)
	}
}

func TestCopyFile(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	src, dst := filepath.Join(dir, "template.json"), filepath.Join(dir, "copy.json")
	writeTestFile(t, src, `{"template":true}`)

	existed, err := utils.CopyFile(src, dst)
	if err != nil || existed {
		t.Fatalf("expected a fresh copy, got existed=%v err=%v", existed, err)
	}

	if got, _ := os.ReadFile(dst); string(got) != `{"template":true}` {
		t.Errorf("expected the copy to match the source, got %q", got)
	}

	writeTestFile(t, dst, `{"edited":true}`)

	existed, err = utils.CopyFile(src, dst)
	if err != nil || !existed {
		t.Errorf("expected the existing file to be reported, got existed=%v err=%v", existed, err)
	}

	if got, _ := os.ReadFile(dst); string(got) != `{"edited":true}` {
		t.Errorf("expected the user's file to be kept, got %q", got)
	}

	missingDst := filepath.Join(dir, "never.json")
	if _, err := utils.CopyFile(filepath.Join(dir, "missing.json"), missingDst); err == nil {
		t.Error("expected an error for a missing source")
	}

	if _, err := os.Stat(missingDst); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("expected no destination file for a missing source, got %v", err)
	}
}
