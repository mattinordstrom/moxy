package utils

import "time"

func SetCacheDuration(cleaner interface{ Cleanup(f func()) }, duration time.Duration) {
	orig := cacheDuration
	cacheDuration = duration

	cleaner.Cleanup(func() { cacheDuration = orig })
}
