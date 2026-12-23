package main

import (
    "log"
    "net/http"
    "net/http/httputil"
    "net/url"
    "os"
    "os/exec"
    "os/signal"
    "strings"
    "syscall"
    "time"
)

func proxy(port, path string) *httputil.ReverseProxy {
    target, _ := url.Parse("http://127.0.0.1:" + port)
    p := httputil.NewSingleHostReverseProxy(target)
    original := p.Director
    p.Director = func(r *http.Request) {
        original(r)
        if path != "" {
            r.URL.Path = path
            r.URL.RawPath = ""
        }
        for key := range r.Header {
            if strings.HasPrefix(strings.ToLower(key), "x-forwarded-") || strings.EqualFold(key, "Forwarded") {
                r.Header.Del(key)
            }
        }
        r.Host = "opsbridge-auth.onrender.com"
        r.Header.Set("X-Forwarded-Host", r.Host)
        r.Header.Set("X-Forwarded-Port", "443")
        r.Header.Set("X-Forwarded-Proto", "https")
        r.Header["X-Forwarded-For"] = nil
    }
    p.ModifyResponse = func(r *http.Response) error {
        r.Header.Set("Cache-Control", "no-store")
        return nil
    }
    p.ErrorHandler = func(w http.ResponseWriter, _ *http.Request, _ error) {
        http.Error(w, "Identity service starting", http.StatusServiceUnavailable)
    }
    return p
}

func main() {
    if len(os.Getenv("PORTFOLIO_PASSWORD")) < 16 {
        log.Fatal("Demo login required")
    }
    cmd := exec.Command("/opt/keycloak/bin/kc.sh", "start", "--optimized", "--import-realm")
    cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
    if err := cmd.Start(); err != nil {
        log.Fatal(err)
    }
    go func() { log.Fatal(cmd.Wait()) }()
    signals := make(chan os.Signal, 1)
    signal.Notify(signals, syscall.SIGTERM, syscall.SIGINT)
    go func() { <-signals; _ = cmd.Process.Signal(syscall.SIGTERM); os.Exit(0) }()
    health, oidc := proxy("8080", "/realms/opsbridge/.well-known/openid-configuration"), proxy("8080", "")
    port := os.Getenv("PORT")
    if port == "" { port = "10000" }
    server := &http.Server{
        Addr: ":" + port,
        ReadHeaderTimeout: 5 * time.Second,
        Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            path := r.URL.Path
            if path == "/health" {
                health.ServeHTTP(w, r)
                return
            }
            if r.URL.RawPath != "" || strings.Contains(path, "..") || strings.ContainsRune(path, '\\') ||
                (!strings.HasPrefix(path, "/realms/opsbridge/") && !strings.HasPrefix(path, "/resources/")) {
                http.NotFound(w, r)
                return
            }
            switch r.Method {
            case http.MethodGet, http.MethodHead, http.MethodOptions, http.MethodPost:
                r.Body = http.MaxBytesReader(w, r.Body, 65536)
                oidc.ServeHTTP(w, r)
            default:
                w.WriteHeader(http.StatusMethodNotAllowed)
            }
        }),
    }
    log.Fatal(server.ListenAndServe())
}
