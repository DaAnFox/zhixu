package data

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"golang.org/x/crypto/argon2"
)

const (
	encPrefix    = "enc:v1:"
	argonTime    = 3
	argonMemory  = 64 * 1024 // 64 MB
	argonThreads = 1
	argonKeyLen  = 32
)

var (
	cryptoMu      sync.RWMutex
	dek           []byte
	cryptoEnabled bool
	cryptoMode    string
)

// autoKeyPath auto 模式的本地密钥文件(exe 同目录 data/zhixu.key)。
func autoKeyPath() string {
	return filepath.Join(GetDataDir(), "zhixu.key")
}

// InitCrypto 读取配置并初始化密钥(auto 模式加载本地密钥;password 模式保持锁定)。
func InitCrypto() error {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	enabled, err := GetSetting("crypto.enabled")
	if err != nil {
		return err
	}
	cryptoEnabled = enabled == "1"
	if !cryptoEnabled {
		cryptoMode = ""
		dek = nil
		return nil
	}
	mode, err := GetSetting("crypto.mode")
	if err != nil {
		return err
	}
	cryptoMode = mode
	if mode == "auto" {
		b, err := os.ReadFile(autoKeyPath())
		if err != nil {
			return errors.New("auto 密钥文件缺失: " + err.Error())
		}
		if len(b) != 32 {
			return errors.New("auto 密钥长度异常")
		}
		dek = b
	}
	return nil
}

// CryptoStatus 返回加密状态(供前端)。
func CryptoStatus() map[string]any {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	return map[string]any{
		"enabled":  cryptoEnabled,
		"mode":     cryptoMode,
		"unlocked": len(dek) == 32,
	}
}

// EnableEncryption 启用加密(mode: "password" | "auto")。
func EnableEncryption(mode, password string) error {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	newDEK := make([]byte, 32)
	if _, err := rand.Read(newDEK); err != nil {
		return err
	}
	switch mode {
	case "password":
		if len(password) < 6 {
			return errors.New("主密码至少 6 位")
		}
		salt := make([]byte, 16)
		if _, err := rand.Read(salt); err != nil {
			return err
		}
		kek := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
		wrapped, err := aesGCMSeal(kek, newDEK)
		if err != nil {
			return err
		}
		if err := SetSetting("crypto.kek_salt", base64.StdEncoding.EncodeToString(salt)); err != nil {
			return err
		}
		if err := SetSetting("crypto.kek_wrap", base64.StdEncoding.EncodeToString(wrapped)); err != nil {
			return err
		}
	case "auto":
		keyPath := autoKeyPath()
		if err := os.MkdirAll(filepath.Dir(keyPath), 0755); err != nil {
			return err
		}
		if err := os.WriteFile(keyPath, newDEK, 0600); err != nil {
			return err
		}
	default:
		return errors.New("未知加密模式")
	}
	if err := SetSetting("crypto.enabled", "1"); err != nil {
		return err
	}
	if err := SetSetting("crypto.mode", mode); err != nil {
		return err
	}
	if err := SetSetting("crypto.version", "v1"); err != nil {
		return err
	}
	cryptoEnabled = true
	cryptoMode = mode
	dek = newDEK
	return nil
}

// UnlockWithPassword 用主密码还原 DEK(password 模式)。
func UnlockWithPassword(password string) error {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	saltB64, err := GetSetting("crypto.kek_salt")
	if err != nil {
		return err
	}
	wrapB64, err := GetSetting("crypto.kek_wrap")
	if err != nil {
		return err
	}
	salt, err := base64.StdEncoding.DecodeString(saltB64)
	if err != nil {
		return err
	}
	wrapped, err := base64.StdEncoding.DecodeString(wrapB64)
	if err != nil {
		return err
	}
	kek := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	key, err := aesGCMOpen(kek, wrapped)
	if err != nil {
		return errors.New("主密码错误")
	}
	dek = key
	return nil
}

// EncryptContent 加密正文;空串或未启用时原样返回。
func EncryptContent(plain string) (string, error) {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	if !cryptoEnabled || plain == "" {
		return plain, nil
	}
	if len(dek) != 32 {
		return "", errors.New("加密未解锁")
	}
	ct, err := aesGCMSeal(dek, []byte(plain))
	if err != nil {
		return "", err
	}
	return encPrefix + base64.StdEncoding.EncodeToString(ct), nil
}

// DecryptContent 解密正文;无前缀视为明文原样返回。
func DecryptContent(cipherText string) (string, error) {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	if !strings.HasPrefix(cipherText, encPrefix) {
		return cipherText, nil
	}
	if len(dek) != 32 {
		return "", errors.New("加密未解锁")
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(cipherText, encPrefix))
	if err != nil {
		return "", err
	}
	pt, err := aesGCMOpen(dek, raw)
	if err != nil {
		return "", err
	}
	return string(pt), nil
}

func aesGCMSeal(key, data []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, data, nil), nil
}

func aesGCMOpen(key, sealed []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(sealed) < gcm.NonceSize() {
		return nil, errors.New("密文过短")
	}
	nonce, ct := sealed[:gcm.NonceSize()], sealed[gcm.NonceSize():]
	return gcm.Open(nil, nonce, ct, nil)
}

// MigratePlaintext 将存量明文正文加密,返回处理条数(幂等:已带前缀跳过)。
func MigratePlaintext() (int, error) {
	if err := ensureUnlocked(); err != nil {
		return 0, err
	}
	total := 0
	migrateTable := func(table string) error {
		rows, err := db.Query("SELECT id, content FROM " + table)
		if err != nil {
			return err
		}
		type rec struct {
			id, content string
		}
		var recs []rec
		for rows.Next() {
			var r rec
			if err := rows.Scan(&r.id, &r.content); err != nil {
				rows.Close()
				return err
			}
			if r.content != "" && !strings.HasPrefix(r.content, encPrefix) {
				recs = append(recs, r)
			}
		}
		rows.Close()
		for _, r := range recs {
			ct, err := EncryptContent(r.content)
			if err != nil {
				return err
			}
			if _, err := db.Exec("UPDATE "+table+" SET content = ? WHERE id = ?", ct, r.id); err != nil {
				return err
			}
			total++
		}
		return nil
	}
	if err := migrateTable("knowledge_documents"); err != nil {
		return total, err
	}
	if err := migrateTable("diaries"); err != nil {
		return total, err
	}
	return total, nil
}

func ensureUnlocked() error {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	if !cryptoEnabled {
		return nil // 未启用加密无需迁移
	}
	if len(dek) != 32 {
		return errors.New("加密未解锁")
	}
	return nil
}

// resetCrypto 仅供测试。
func resetCrypto() {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	dek = nil
	cryptoEnabled = false
	cryptoMode = ""
}
