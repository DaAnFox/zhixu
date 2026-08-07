package server

import (
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/text/encoding/simplifiedchinese"
	"zhixu/data"
)

// importFile 接收 multipart 文件,返回其文本内容(限 5MB)。
func importFile(c *gin.Context) {
	file, _, err := c.Request.FormFile("file")
	if err != nil {
		badRequest(c, "缺少文件")
		return
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, 5<<20))
	if err != nil {
		internal(c, "读取文件失败")
		return
	}
	if len(raw) == 0 {
		badRequest(c, "文件内容为空")
		return
	}
	text := string(raw)
	if !isUTF8(raw) {
		if u, derr := simplifiedchinese.GBK.NewDecoder().Bytes(raw); derr == nil {
			text = string(u)
		}
	}
	OK(c, gin.H{"text": text})
}

func isUTF8(b []byte) bool {
	return strings.ToValidUTF8(string(b), "\uFFFD") == string(b)
}

// exportWord 导出知识文档为 docx。
func exportWord(c *gin.Context) {
	doc, err := data.GetKnowledgeDocument(c.Param("docId"))
	if err != nil || doc == nil {
		notFound(c, "文档不存在")
		return
	}
	// 正文加解密由阶段 D(crypto)接入,此处直接取 content
	content := doc.Content
	blob, err := buildDocx(doc.Title, htmlToPlain(content))
	if err != nil {
		internal(c, "生成 docx 失败")
		return
	}
	c.Header("Content-Disposition", "attachment; filename=\""+doc.Title+".docx\"")
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", blob)
}

// backupData 复制 db 与 wal 到 data/backups/ 时间戳目录。
func backupData(c *gin.Context) {
	path, size, err := data.BackupDatabase()
	if err != nil {
		internal(c, "备份失败: "+err.Error())
		return
	}
	OK(c, gin.H{"path": path, "size": size, "at": time.Now().Format(time.RFC3339)})
}

func registerFileRoutes(r *gin.RouterGroup) {
	r.POST("/files/import", importFile)
	r.GET("/files/export-word/:docId", exportWord)
	r.POST("/files/backup", backupData)
}
