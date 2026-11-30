package config_test

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/mattinordstrom/moxy/config"
)

func resetConfig(t *testing.T) {
	t.Helper()

	orig := config.AppConfig
	config.AppConfig = config.Config{}

	t.Cleanup(func() { config.AppConfig = orig })
}

//nolint:paralleltest // loads into the global config
func TestLoadConfig(t *testing.T) {
	resetConfig(t)

	path := filepath.Join(t.TempDir(), "config.yml")
	content := `defaults:
  route: "http://localhost:8099"
  insecure: true
  payloadArchivePath: "/tmp/archive/"
admin:
  autoSortJsonKeys: true
  maxLogEntries: 50
cors:
  allowedOrigins: ["http://myapp.local:3000"]
`

	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := config.LoadConfig(path); err != nil {
		t.Fatal(err)
	}

	got := config.AppConfig
	if got.Defaults.DefaultRoute != "http://localhost:8099" || !got.Defaults.DefaultInsecure ||
		got.Defaults.PayloadArchivePath != "/tmp/archive/" || !got.Admin.AutoSortJSONKeys ||
		got.Admin.MaxLogEntries == nil || *got.Admin.MaxLogEntries != 50 ||
		!slices.Equal(got.CORS.AllowedOrigins, []string{"http://myapp.local:3000"}) {
		t.Errorf("unexpected config %+v", got)
	}
}

//nolint:paralleltest // loads into the global config
func TestTemplateConfigHasSafeDefaults(t *testing.T) {
	resetConfig(t)

	if err := config.LoadConfig("../templates/config_template.yml"); err != nil {
		t.Fatal(err)
	}

	got := config.AppConfig
	if got.Defaults.DefaultRoute == "" || got.Defaults.DefaultInsecure || len(got.CORS.AllowedOrigins) != 0 ||
		got.Admin.MaxLogEntries == nil {
		t.Errorf("unexpected template config %+v", got)
	}
}

//nolint:paralleltest // loads into the global config
func TestLoadConfigErrors(t *testing.T) {
	resetConfig(t)

	dir := t.TempDir()

	if err := config.LoadConfig(filepath.Join(dir, "missing.yml")); err == nil {
		t.Error("expected an error for a missing config file")
	}

	broken := filepath.Join(dir, "broken.yml")
	if err := os.WriteFile(broken, []byte("defaults:\n  route: [unclosed\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := config.LoadConfig(broken); err == nil {
		t.Error("expected an error for invalid YAML")
	}
}
