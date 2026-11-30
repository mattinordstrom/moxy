package httphandling

import (
	"errors"
	"fmt"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"

	"github.com/mattinordstrom/moxy/config"
	"github.com/mattinordstrom/moxy/utils"
)

var (
	errHostNotAllowed   = errors.New("open the admin UI via localhost or 127.0.0.1")
	errRemoteNotLocal   = errors.New("the admin UI only accepts requests from the machine moxy runs on")
	errCrossOrigin      = errors.New("cross-origin request")
	errContentTypeNotOK = errors.New("content type must be application/json")
)

func isAdminPath(req *http.Request) bool {
	return strings.HasPrefix(fmt.Sprint(req.URL), "/moxyadminui")
}

// The admin API can read and write files, so it stays local even with -a; the Host check stops DNS rebinding.
func checkAdminHost(req *http.Request) error {
	remoteHost, _, err := net.SplitHostPort(req.RemoteAddr)
	if remoteIP := net.ParseIP(remoteHost); err != nil || remoteIP == nil || !remoteIP.IsLoopback() {
		if err != nil {
			remoteHost = req.RemoteAddr
		}

		return fmt.Errorf("%w (this request came from %s)", errRemoteNotLocal, remoteHost)
	}

	if !isLoopbackHost(req.Host) {
		return fmt.Errorf("%w, not %s", errHostNotAllowed, req.Host)
	}

	return nil
}

func checkSameOrigin(req *http.Request) error {
	site := req.Header.Get("Sec-Fetch-Site")
	if site != "" && site != "same-origin" && site != "none" {
		return fmt.Errorf("%w: Sec-Fetch-Site %s", errCrossOrigin, site)
	}

	origin := req.Header.Get("Origin")
	if origin == "" {
		return nil
	}

	originURL, err := url.Parse(origin)
	if err != nil || originURL.Host == "" || !strings.EqualFold(originURL.Host, req.Host) {
		return fmt.Errorf("%w: Origin %s", errCrossOrigin, origin)
	}

	return nil
}

// A JSON content type forces a CORS preflight, which other sites can't pass.
func checkJSONContentType(req *http.Request) error {
	mediaType, _, err := mime.ParseMediaType(req.Header.Get("Content-Type"))
	if err != nil || mediaType != jsonContentType {
		return errContentTypeNotOK
	}

	return nil
}

func adminWebSocketAllowed(req *http.Request) bool {
	err := checkAdminHost(req)
	if err == nil {
		err = checkSameOrigin(req)
	}

	if err != nil {
		log.Printf("Blocked admin websocket from %s: %q", req.RemoteAddr, err.Error()) //nolint:gosec // %q escapes control characters

		return false
	}

	return true
}

func guardAdminRequest(resWriter http.ResponseWriter, req *http.Request) bool {
	err := checkAdminHost(req)

	if err == nil && req.Method != http.MethodGet && req.Method != http.MethodHead {
		err = checkSameOrigin(req)
		if err == nil {
			err = checkJSONContentType(req)
		}
	}

	if err == nil {
		return true
	}

	log.Printf("Blocked admin request %q %q from %s: %q", req.Method, req.URL.Path, req.RemoteAddr, err.Error()) //nolint:gosec // %q escapes control characters

	status := http.StatusForbidden
	if errors.Is(err, errContentTypeNotOK) {
		status = http.StatusUnsupportedMediaType
	}

	http.Error(resWriter, "Forbidden: "+err.Error(), status)

	return false
}

var blockedOrigins sync.Map

// Reflecting any origin would let every website you visit read mock and proxied responses.
func originAllowed(origin string, host string) bool {
	originURL, err := url.Parse(origin)
	if err == nil && originURL.Host != "" && (isLoopbackHost(originURL.Host) || strings.EqualFold(originURL.Host, host)) {
		return true
	}

	for _, allowed := range config.AppConfig.CORS.AllowedOrigins {
		if allowed == "*" || strings.EqualFold(strings.TrimSuffix(allowed, "/"), origin) {
			return true
		}
	}

	return false
}

func reportBlockedOrigin(origin string) {
	if _, seen := blockedOrigins.LoadOrStore(origin, true); seen {
		return
	}

	msg := fmt.Sprintf("Blocked request from origin %q, add it to cors.allowedOrigins in config.yml to allow it", origin)
	log.Println(msg) //nolint:gosec // %q escapes control characters
	recordEvent(LogEntry{Type: utils.EventTypeError, Message: msg})
	updateAdminWithLatest(msg, utils.EventTypeError, nil)
}

func wsMockOriginAllowed(req *http.Request) bool {
	origin := req.Header.Get("Origin")
	if origin == "" || originAllowed(origin, req.Host) {
		return true
	}

	reportBlockedOrigin(origin)

	return false
}
