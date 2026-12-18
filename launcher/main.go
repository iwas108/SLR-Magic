package main

import (
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Injected at build time via -ldflags
var (
	AppVersion = "dev"
	BuildTime  = "unknown"
)

//go:embed all:dist
var distFS embed.FS

// Explicit MIME types: Windows registry overrides can serve .js as text/plain (blocking
// module scripts), and Go has no builtin .woff2 mapping.
func init() {
	for ext, typ := range map[string]string{
		".js":    "application/javascript; charset=utf-8",
		".mjs":   "application/javascript; charset=utf-8",
		".css":   "text/css; charset=utf-8",
		".woff2": "font/woff2",
	} {
		_ = mime.AddExtensionType(ext, typ)
	}
}

func openBrowser(url string) error {
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		return exec.Command("open", url).Start()
	default:
		return exec.Command("xdg-open", url).Start()
	}
}

var (
	shutdownMu    sync.Mutex
	shutdownTimer *time.Timer
)

func cancelPendingShutdown() {
	shutdownMu.Lock()
	defer shutdownMu.Unlock()
	if shutdownTimer != nil {
		shutdownTimer.Stop()
		shutdownTimer = nil
	}
}

func scheduleGracefulShutdown() {
	shutdownMu.Lock()
	defer shutdownMu.Unlock()
	if shutdownTimer != nil {
		shutdownTimer.Stop()
	}
	shutdownTimer = time.AfterFunc(4*time.Second, func() {
		log.Println("Browser session closed (shutdown grace period elapsed). Terminating SLR Viewer...")
		os.Exit(0)
	})
}

func loadCliSnapshot(candidatePath string) ([]byte, string, bool, string) {
	if candidatePath == "" {
		return nil, "", false, ""
	}
	absPath, err := filepath.Abs(candidatePath)
	if err != nil {
		return nil, "", false, fmt.Sprintf("Unable to resolve path %s: %v", candidatePath, err)
	}
	data, err := os.ReadFile(absPath)
	if err != nil {
		errMsg := fmt.Sprintf("Unable to read snapshot file %s: %v", absPath, err)
		log.Printf("Warning: %s", errMsg)
		return nil, "", false, errMsg
	}
	name := filepath.Base(absPath)
	log.Printf("Loaded input snapshot from CLI: %s (%d bytes)", name, len(data))
	return data, name, true, ""
}

func registerApiHandlers(lastHeartbeat *int64, snapshotBytes []byte, snapshotFilename string, hasSnapshot bool, snapshotLoadErr string) {
	http.HandleFunc("/api/heartbeat", func(w http.ResponseWriter, r *http.Request) {
		cancelPendingShutdown()
		atomic.StoreInt64(lastHeartbeat, time.Now().Unix())
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"ok"}`))
	})

	http.HandleFunc("/api/shutdown", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"shutting_down"}`))
		scheduleGracefulShutdown()
	})

	snapshotHandler := func(w http.ResponseWriter, r *http.Request) {
		if snapshotLoadErr != "" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": snapshotLoadErr})
			return
		}
		if !hasSnapshot {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			w.Write([]byte(`{"error":"No snapshot loaded via CLI"}`))
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", snapshotFilename))
		w.WriteHeader(http.StatusOK)
		w.Write(snapshotBytes)
	}
	http.HandleFunc("/api/snapshot", snapshotHandler)
	http.HandleFunc("/initial-snapshot", snapshotHandler)
}

func registerStaticHandler() {
	subFS, err := fs.Sub(distFS, "dist")
	if err != nil {
		log.Fatalf("Fatal: Failed to mount embedded dist filesystem: %v", err)
	}
	fileServer := http.FileServer(http.FS(subFS))
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		path := strings.TrimPrefix(r.URL.Path, "/")
		if path == "" || path == "index.html" {
			cancelPendingShutdown()
		}
		if path != "" && !strings.HasPrefix(path, "api/") && path != "initial-snapshot" {
			if f, err := subFS.Open(path); err != nil {
				if strings.HasPrefix(path, "assets/") || strings.HasPrefix(path, "fonts/") {
					http.NotFound(w, r)
					return
				}
				r.URL.Path = "/"
				cancelPendingShutdown()
			} else {
				f.Close()
			}
		}
		fileServer.ServeHTTP(w, r)
	})
}

func startHeartbeatMonitor(lastHeartbeat *int64) {
	go func() {
		time.Sleep(30 * time.Second)
		for {
			time.Sleep(2 * time.Second)
			if time.Now().Unix()-atomic.LoadInt64(lastHeartbeat) > 60 {
				log.Println("Browser session closed (heartbeat timeout). Auto-terminating SLR Viewer...")
				os.Exit(0)
			}
		}
	}()
}

func main() {
	portFlag := flag.Int("port", 0, "TCP port on 127.0.0.1 to bind (0 = dynamic port)")
	noBrowserFlag := flag.Bool("no-browser", false, "Do not automatically open the browser")
	versionFlag := flag.Bool("version", false, "Print version and exit")
	shortVersionFlag := flag.Bool("v", false, "Print version and exit")
	flag.Usage = func() {
		fmt.Fprintf(os.Stderr, "Usage: slr-viewer [flags] [snapshot.slr-viewer]\n")
		flag.PrintDefaults()
	}
	flag.Parse()

	if *versionFlag || *shortVersionFlag || (flag.NArg() > 0 && strings.ToLower(flag.Arg(0)) == "version") {
		fmt.Printf("SLR Viewer %s (Build Time: %s)\n", AppVersion, BuildTime)
		os.Exit(0)
	}

	snapshotArg := ""
	if flag.NArg() > 0 {
		snapshotArg = flag.Arg(0)
	}
	snapshotBytes, snapshotFilename, hasSnapshot, snapshotLoadErr := loadCliSnapshot(snapshotArg)

	listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *portFlag))
	if err != nil {
		log.Fatalf("Fatal: Failed to bind to loopback port %d: %v", *portFlag, err)
	}
	defer listener.Close()

	port := listener.Addr().(*net.TCPAddr).Port
	var lastHeartbeat int64
	atomic.StoreInt64(&lastHeartbeat, time.Now().Unix())

	registerApiHandlers(&lastHeartbeat, snapshotBytes, snapshotFilename, hasSnapshot, snapshotLoadErr)
	registerStaticHandler()
	startHeartbeatMonitor(&lastHeartbeat)

	targetURL := fmt.Sprintf("http://127.0.0.1:%d/", port)
	if hasSnapshot || snapshotLoadErr != "" {
		targetURL = fmt.Sprintf("http://127.0.0.1:%d/?autoload=initial-snapshot", port)
	}

	log.Printf("=========================================================")
	log.Printf(" SLR Viewer %s Running", AppVersion)
	log.Printf(" Local Web Server: http://127.0.0.1:%d", port)
	log.Printf(" Press Ctrl+C or close browser window to terminate.")
	log.Printf("=========================================================")

	if !*noBrowserFlag {
		go func() {
			time.Sleep(250 * time.Millisecond)
			if err := openBrowser(targetURL); err != nil {
				log.Printf("Notice: Please open your browser manually at %s", targetURL)
			}
		}()
	}

	server := &http.Server{}
	if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
		log.Fatalf("Server stopped with error: %v", err)
	}
}
