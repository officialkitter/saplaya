// Saplaya e-Office procurement service. Stateless: the gateway sends the data, this service
// returns the runner list, the price matrix or the packing slips. Standard library only.
package main

import (
	"crypto/subtle"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"
)

const maxBody = 4 << 20

func decode[T any](w http.ResponseWriter, r *http.Request) (T, bool) {
	var value T
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	if err := decoder.Decode(&value); err != nil {
		http.Error(w, `{"error":"invalid request"}`, http.StatusBadRequest)
		return value, false
	}
	return value, true
}

func reply(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("write failed: %v", err)
	}
}

// Only the gateway may call this service: it must send the shared key.
func guarded(key string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
			return
		}
		if key != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("x-eoffice-key")), []byte(key)) != 1 {
			http.Error(w, `{"error":"forbidden"}`, http.StatusForbidden)
			return
		}
		next(w, r)
	}
}

func newMux(key string) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		reply(w, map[string]string{"status": "ok", "service": "eoffice-procurement"})
	})
	mux.HandleFunc("/consolidate", guarded(key, func(w http.ResponseWriter, r *http.Request) {
		input, ok := decode[ConsolidateInput](w, r)
		if !ok {
			return
		}
		out, err := consolidate(input)
		if err != nil {
			http.Error(w, `{"error":"invalid date or time"}`, http.StatusBadRequest)
			return
		}
		reply(w, out)
	}))
	mux.HandleFunc("/matrix", guarded(key, func(w http.ResponseWriter, r *http.Request) {
		if input, ok := decode[MatrixInput](w, r); ok {
			reply(w, priceMatrix(input))
		}
	}))
	mux.HandleFunc("/split", guarded(key, func(w http.ResponseWriter, r *http.Request) {
		if input, ok := decode[SplitInput](w, r); ok {
			reply(w, splitSlips(input))
		}
	}))
	return mux
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8081"
	}
	key := os.Getenv("EOFFICE_SERVICE_KEY")
	if key == "" {
		log.Print("EOFFICE_SERVICE_KEY is not set: only run like this on your own computer")
	}
	server := &http.Server{
		Addr:              ":" + port,
		Handler:           newMux(key),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
	}
	log.Printf("e-Office procurement service on :%s", port)
	log.Fatal(server.ListenAndServe())
}
