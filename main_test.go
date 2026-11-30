package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	testhelper "github.com/mattinordstrom/moxy/testhelpers"
	"github.com/mattinordstrom/moxy/utils"
)

func TestMain(m *testing.M) {
	testhelper.SetupTest(m)
}

//nolint:paralleltest // captures the global stdout
func TestGetEventString(t *testing.T) {
	output := testhelper.CaptureOutput(t, PrintInitSetup)

	// Test mock - print payload
	expected := utils.ColorPurple +
		"GET /api/test/mocktesting  ➔  [0 ms] 404 {\"response\":\"mocktest\"}" +
		utils.ColorReset
	test := strings.Contains(output, expected)

	if !test {
		testhelper.PrintAssertError(t, expected, output, "")
	}

	// Test mock - print payloadFromFile and freeze time
	expected = utils.ColorPurple +
		"PUT /api/test/mocktesting2  ➔  [1500 ms] 200 /absolute/path/to/some/file" +
		utils.ColorReset
	test = strings.Contains(output, expected)

	if !test {
		testhelper.PrintAssertError(t, expected, output, "")
	}

	// Test proxy - should be green color
	expected = utils.ColorGreen + "/api/test123  ➔  http://localhost:8088/api/test123" + utils.ColorReset
	test = strings.Contains(output, expected)

	if !test {
		testhelper.PrintAssertError(t, expected, output, "")
	}

	// Test proxy - INACTIVE
	expected = utils.ColorGreen + "/api/test456  ➔  http://localhost:8089/api/test456" + utils.ColorReset +
		utils.ColorRed + " [INACTIVE]" + utils.ColorReset
	test = strings.Contains(output, expected)

	if !test {
		testhelper.PrintAssertError(t, expected, output, "")
	}
}

func TestFirstTimeSetup(t *testing.T) {
	repoDir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	t.Chdir(dir)

	for _, sub := range []string{"templates", "ui"} {
		if err := os.Mkdir(sub, 0o700); err != nil {
			t.Fatal(err)
		}
	}

	for _, name := range []string{"config_template.yml", "mockdef_template.json", "proxydef_template.json", "settings_template.json"} {
		if _, err := utils.CopyFile(filepath.Join(repoDir, "templates", name), filepath.Join("templates", name)); err != nil {
			t.Fatal(err)
		}
	}

	firstTimeSetup()

	for _, file := range []string{"config.yml", "mockdef.json", "proxydef.json", "ui/settings.json"} {
		if _, err := os.Stat(file); err != nil {
			t.Errorf("expected %s to be created: %v", file, err)
		}
	}

	configYML, _ := os.ReadFile("config.yml")
	if strings.Contains(string(configYML), "/absolute_path_to_proj_dir") ||
		!strings.Contains(string(configYML), filepath.ToSlash(repoDir)+"/archive/") {
		t.Errorf("expected the archive path to point into the repo, got %s", configYML)
	}

	if err := os.WriteFile("config.yml", []byte("edited"), 0o600); err != nil {
		t.Fatal(err)
	}

	firstTimeSetup()

	if got, _ := os.ReadFile("config.yml"); string(got) != "edited" {
		t.Errorf("expected an existing config.yml to be kept, got %q", got)
	}
}
