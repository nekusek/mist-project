package api

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

const sessionCookieName = "mist_session"

type ctxKey string

const userCtxKey ctxKey = "mist_user"

type sessionClaims struct {
	Binding  string `json:"binding,omitempty"`
	UserID   int64  `json:"uid"`
	Username string `json:"usr"`
	Role     string `json:"role"`
	Exp      int64  `json:"exp"`
}

func HashPassword(password string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func VerifyPassword(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

func signSession(secret string, claims sessionClaims) (string, error) {
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	encoded := base64.RawURLEncoding.EncodeToString(payload)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(encoded))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return encoded + "." + sig, nil
}

func verifySession(secret, token string) (*sessionClaims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return nil, errors.New("malformed token")
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(parts[0]))
	expectedSig := mac.Sum(nil)
	actualSig, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil || !hmac.Equal(expectedSig, actualSig) {
		return nil, errors.New("invalid signature")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, err
	}
	var claims sessionClaims
	if err := json.Unmarshal(payload, &claims); err != nil {
		return nil, err
	}
	if time.Now().Unix() > claims.Exp {
		return nil, errors.New("session expired")
	}
	return &claims, nil
}

func (s *Server) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(sessionCookieName)
		if err != nil || c.Value == "" {
			writeError(w, http.StatusUnauthorized, "authentication required")
			return
		}
		claims, err := s.validSession(c.Value)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "invalid or expired session")
			return
		}
		if claims.Role != "admin" && !(claims.Role == "viewer" && r.Method == "GET" && !strings.HasSuffix(r.URL.Path, "/users") && r.URL.Path != "/api/v1/network/boot") {
			writeError(w, http.StatusForbidden, "admin access required")
			return
		}
		ctx := context.WithValue(r.Context(), userCtxKey, claims.Username)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func currentUsername(r *http.Request) string {
	if v, ok := r.Context().Value(userCtxKey).(string); ok && v != "" {
		return v
	}
	return "admin"
}

func sessionBinding(hash string) string {
	digest := sha256.Sum256([]byte(hash))
	return base64.RawURLEncoding.EncodeToString(digest[:])
}
func (s *Server) validSession(token string) (*sessionClaims, error) {
	claims, err := verifySession(s.cfg.JWTSecret, token)
	if err != nil {
		return nil, err
	}
	u, err := s.store.GetUserByID(claims.UserID)
	if err != nil || u.InitialCodeHash != "" || u.Username != claims.Username || u.Role != claims.Role || claims.Binding != sessionBinding(u.PasswordHash) {
		return nil, errors.New("session invalidated")
	}
	return claims, nil
}

type attemptLimit struct {
	mu    sync.Mutex
	reset time.Time
	hits  map[string]int
}

func (a *attemptLimit) allow(key string, now time.Time) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if !now.Before(a.reset) {
		a.hits = make(map[string]int)
		a.reset = now.Add(time.Minute)
	}
	if a.hits[key] >= 12 || (len(a.hits) >= 4096 && a.hits[key] == 0) {
		return false
	}
	a.hits[key]++
	return true
}
func (a *attemptLimit) limit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip, _, _ := net.SplitHostPort(r.RemoteAddr)
		if !a.allow(ip, time.Now()) {
			w.Header().Set("Retry-After", "60")
			writeError(w, 429, "Too many authentication attempts")
			return
		}
		next.ServeHTTP(w, r)
	})
}
