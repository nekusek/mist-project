package api

import (
	"io"
	"math"
	"net/http"
	"os"
	"time"

	"github.com/mist-project/mist/internal/models"
)

// The client restores in manifest order, which can differ from partition numbers.
// Use compressed bytes throughout. Boot metadata is not part of this total.
func deployRange(manifest *models.ImageManifest, filename string, size int64) (offset, total int64) {
	if manifest == nil || size <= 0 {
		return 0, 0
	}
	found := false
	for _, p := range manifest.Partitions {
		if p.CompressedBytes <= 0 || p.CompressedBytes > math.MaxInt64-total {
			return 0, 0
		}
		if p.FileName == filename {
			if found || p.CompressedBytes != size {
				return 0, 0
			}
			offset, found = total, true
		}
		total += p.CompressedBytes
	}
	if !found {
		return 0, 0
	}
	return offset, total
}

// Each stream starts its own byte counter. Measure the most recent interval,
// without including already restored partitions in the transfer rate.
type transferSample struct {
	at    time.Time
	bytes int64
}

func (s *transferSample) rate(now time.Time, bytes int64) int64 {
	elapsed := now.Sub(s.at)
	if elapsed < time.Second {
		return -1
	}
	speed := float64(bytes-s.bytes) / elapsed.Seconds()
	s.at, s.bytes = now, bytes
	return int64(speed)
}

func deployProgress(done, total, speed int64) (float64, int64) {
	if total <= 0 {
		return 0, 0
	}
	var eta int64
	if speed > 0 && done < total {
		eta = 1 + (total-done-1)/speed
	}
	return 100 * float64(done) / float64(total), eta
}

// Keep the original 256 KiB checkpoints for cancellation and progress. Passing
// the file directly to HTTP/1 lets Go use sendfile on Linux. TLS and HTTP/2
// need userspace framing, so reuse one buffer for the entire stream.
func streamDeploy(r *http.Request, w http.ResponseWriter, f *os.File, size int64, progress func(int64) bool) {
	const chunk = 256 << 10
	var buf []byte
	if r.TLS != nil || r.ProtoMajor != 1 {
		buf = make([]byte, min(int64(chunk), size))
	}
	for sent := int64(0); sent < size; {
		if r.Context().Err() != nil {
			return
		}
		count := min(int64(chunk), size-sent)
		if buf == nil {
			if _, err := io.CopyN(w, f, count); err != nil {
				return
			}
		} else {
			if _, err := io.ReadFull(f, buf[:count]); err != nil {
				return
			}
			if n, err := w.Write(buf[:count]); err != nil || int64(n) != count {
				return
			}
		}
		sent += count
		if !progress(sent) {
			return
		}
	}
}
