package security

import (
	"fmt"
	"path/filepath"
	"strings"
)

// ValidatePath checks that userPath resolves to a location within root.
// It rejects directory traversal attempts, null bytes, and symlink escapes.
func ValidatePath(root, userPath string) (string, error) {
	if strings.ContainsRune(userPath, 0) {
		return "", fmt.Errorf("path contains null byte")
	}

	if strings.Contains(userPath, "..") {
		return "", fmt.Errorf("path contains '..' segment")
	}

	cleaned := filepath.Clean(filepath.Join(root, userPath))

	resolved, err := filepath.EvalSymlinks(cleaned)
	if err != nil {
		return "", fmt.Errorf("resolve path: %w", err)
	}

	canonicalRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", fmt.Errorf("resolve root: %w", err)
	}

	// Ensure trailing separator for prefix match to prevent
	// /images matching /images-other.
	if !strings.HasPrefix(resolved, canonicalRoot+string(filepath.Separator)) && resolved != canonicalRoot {
		return "", fmt.Errorf("path escapes root directory")
	}

	return resolved, nil
}
