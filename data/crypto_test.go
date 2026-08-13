package data

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestCrypto(t *testing.T) {
	if err := InitDBTest(filepath.Join(t.TempDir(), "crypto.db")); err != nil {
		t.Fatalf("init: %v", err)
	}
	defer Close()

	t.Run("启用密码模式并往返加解密", func(t *testing.T) {
		resetCrypto()
		if err := EnableEncryption("password", "secret123"); err != nil {
			t.Fatalf("enable: %v", err)
		}
		if err := UnlockWithPassword("secret123"); err != nil {
			t.Fatalf("unlock: %v", err)
		}
		ct, err := EncryptContent("<p>你好,知序</p>")
		if err != nil {
			t.Fatalf("encrypt: %v", err)
		}
		if ct == "<p>你好,知序</p>" || len(ct) < 20 {
			t.Fatalf("密文异常: %q", ct)
		}
		pt, err := DecryptContent(ct)
		if err != nil {
			t.Fatalf("decrypt: %v", err)
		}
		if pt != "<p>你好,知序</p>" {
			t.Fatalf("往返不一致: %q", pt)
		}
	})

	t.Run("错误密码解锁失败", func(t *testing.T) {
		resetCrypto()
		_ = EnableEncryption("password", "secret123")
		if err := UnlockWithPassword("wrong"); err == nil {
			t.Fatal("错误密码不应解锁成功")
		}
	})

	t.Run("未解锁时加密失败", func(t *testing.T) {
		resetCrypto()
		_ = EnableEncryption("password", "abc123")
		// 模拟重启:清除内存 DEK 后重新加载配置(password 模式不自动解锁)
		resetCrypto()
		if err := InitCrypto(); err != nil {
			t.Fatalf("init: %v", err)
		}
		if _, err := EncryptContent("x"); err == nil {
			t.Fatal("未解锁不应能加密")
		}
	})

	t.Run("auto 模式自动密钥", func(t *testing.T) {
		resetCrypto()
		if err := EnableEncryption("auto", ""); err != nil {
			t.Fatalf("enable auto: %v", err)
		}
		// 模拟重启:重新加载 auto 密钥
		resetCrypto()
		if err := InitCrypto(); err != nil {
			t.Fatalf("init auto: %v", err)
		}
		ct, err := EncryptContent("auto 测试")
		if err != nil {
			t.Fatalf("encrypt auto: %v", err)
		}
		pt, err := DecryptContent(ct)
		if err != nil || pt != "auto 测试" {
			t.Fatalf("auto 往返失败: %q %v", pt, err)
		}
	})

	t.Run("明文迁移幂等", func(t *testing.T) {
		resetCrypto()
		_ = EnableEncryption("password", "migrate123")
		_ = UnlockWithPassword("migrate123")
		// 建一条明文文档
		cat, err := CreateKnowledgeCategory("迁移", nil, "work")
		if err != nil {
			t.Fatalf("create cat: %v", err)
		}
		doc, err := CreateKnowledgeDocument(cat.ID, "迁移文档")
		if err != nil {
			t.Fatalf("create doc: %v", err)
		}
		if _, err := db.Exec("UPDATE knowledge_documents SET content = ? WHERE id = ?", "<p>明文正文</p>", doc.ID); err != nil {
			t.Fatalf("seed plain: %v", err)
		}
		n, err := MigratePlaintext()
		if err != nil {
			t.Fatalf("migrate: %v", err)
		}
		if n != 1 {
			t.Fatalf("期望迁移 1 条,实际 %d", n)
		}
		// 幂等:再次迁移为 0
		n2, err := MigratePlaintext()
		if err != nil {
			t.Fatalf("migrate again: %v", err)
		}
		if n2 != 0 {
			t.Fatalf("幂等失败: 第二次迁移 %d 条", n2)
		}
		// 库中已是密文,且可解密还原
		var stored string
		if err := db.QueryRow("SELECT content FROM knowledge_documents WHERE id = ?", doc.ID).Scan(&stored); err != nil {
			t.Fatalf("query stored: %v", err)
		}
		if !strings.HasPrefix(stored, encPrefix) {
			t.Fatalf("迁移后应为密文: %q", stored)
		}
		pt, err := DecryptContent(stored)
		if err != nil || pt != "<p>明文正文</p>" {
			t.Fatalf("迁移后解密还原失败: %q %v", pt, err)
		}
	})

	t.Run("加密启用时保存与读取往返", func(t *testing.T) {
		resetCrypto()
		_ = EnableEncryption("password", "round123")
		_ = UnlockWithPassword("round123")
		cat, err := CreateKnowledgeCategory("往返", nil, "work")
		if err != nil {
			t.Fatalf("create cat: %v", err)
		}
		doc, err := CreateKnowledgeDocument(cat.ID, "往返文档")
		if err != nil {
			t.Fatalf("create doc: %v", err)
		}
		if err := UpdateKnowledgeDocument(doc.ID, map[string]interface{}{"content": "<p>加密往返内容</p>"}); err != nil {
			t.Fatalf("update: %v", err)
		}
		got, err := GetKnowledgeDocument(doc.ID)
		if err != nil {
			t.Fatalf("get: %v", err)
		}
		if got.Content != "<p>加密往返内容</p>" {
			t.Fatalf("读取应为明文: %q", got.Content)
		}
		// 库中为密文
		var stored string
		_ = db.QueryRow("SELECT content FROM knowledge_documents WHERE id = ?", doc.ID).Scan(&stored)
		if !strings.HasPrefix(stored, encPrefix) {
			t.Fatalf("库中应为密文: %q", stored)
		}
	})
}
