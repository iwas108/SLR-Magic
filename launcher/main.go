package main

import (
	"embed"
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

func handleVersionFlag() {
	if len(os.Args) <= 1 {
		return
	}
	arg := strings.ToLower(os.Args[1])
	if arg == "--version" || arg == "-v" || arg == "version" {
		fmt.Printf("SLR Viewer %s (Build Time: %s)\n", AppVersion, BuildTime)
		os.Exit(0)
	}
}

func loadCliSnapshot() ([]byte, string, bool) {
	if len(os.Args) <= 1 || strings.HasPrefix(os.Args[1], "-") {
		return nil, "", false
	}
	candidatePath := os.Args[1]
	absPath, err := filepath.Abs(candidatePath)
	if err != nil {
		return nil, "", false
	}
	data, err := os.ReadFile(absPath)
	if err != nil {
		log.Printf("Warning: Unable to read file at %s: %v", candidatePath, err)
		return nil, "", false
	}
	name := filepath.Base(absPath)
	log.Printf("Loaded input snapshot from CLI: %s (%d bytes)", name, len(data))
	return data, name, true
}

func registerApiHandlers(lastHeartbeat *int64, snapshotBytes []byte, snapshotFilename string, hasSnapshot bool) {
	http.HandleFunc("/api/heartbeat", func(w http.ResponseWriter, r *http.Request) {
		atomic.StoreInt64(lastHeartbeat, time.Now().Unix())
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"ok"}`))
	})

	http.HandleFunc("/api/shutdown", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"shutting_down"}`))
		go func() {
			time.Sleep(500 * time.Millisecond)
			log.Println("Browser session closed (shutdown beacon received). Terminating SLR Viewer...")
			os.Exit(0)
		}()
	})

	snapshotHandler := func(w http.ResponseWriter, r *http.Request) {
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
		if path != "" && !strings.HasPrefix(path, "api/") && path != "initial-snapshot" {
			if f, err := subFS.Open(path); err != nil {
				if strings.HasPrefix(path, "assets/") || strings.HasPrefix(path, "fonts/") {
					http.NotFound(w, r)
					return
				}
				r.URL.Path = "/"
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
	handleVersionFlag()
	snapshotBytes, snapshotFilename, hasSnapshot := loadCliSnapshot()

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatalf("Fatal: Failed to bind to dynamic loopback port: %v", err)
	}
	defer listener.Close()

	port := listener.Addr().(*net.TCPAddr).Port
	var lastHeartbeat int64
	atomic.StoreInt64(&lastHeartbeat, time.Now().Unix())

	registerApiHandlers(&lastHeartbeat, snapshotBytes, snapshotFilename, hasSnapshot)
	registerStaticHandler()
	startHeartbeatMonitor(&lastHeartbeat)

	targetURL := fmt.Sprintf("http://127.0.0.1:%d/", port)
	if hasSnapshot {
		targetURL = fmt.Sprintf("http://127.0.0.1:%d/?autoload=initial-snapshot", port)
	}

	log.Printf("=========================================================")
	log.Printf(" SLR Viewer %s Running", AppVersion)
	log.Printf(" Local Web Server: http://127.0.0.1:%d", port)
	log.Printf(" Press Ctrl+C or close browser window to terminate.")
	log.Printf("=========================================================")

	go func() {
		time.Sleep(250 * time.Millisecond)
		if err := openBrowser(targetURL); err != nil {
			log.Printf("Notice: Please open your browser manually at %s", targetURL)
		}
	}()

	server := &http.Server{}
	if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
		log.Fatalf("Server stopped with error: %v", err)
	}
}
