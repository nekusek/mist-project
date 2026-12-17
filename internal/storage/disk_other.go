//go:build !linux

package storage

import "github.com/mist-project/mist/internal/models"

func GetDiskUsage(path string) models.DiskUsage {
	return models.DiskUsage{Path: path}
}
