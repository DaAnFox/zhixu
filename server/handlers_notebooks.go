package server

import (
	"strings"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type notebookReq struct {
	Name       string                 `json:"name"`
	Status     string                 `json:"status"`
	NotebookID string                 `json:"notebookId"`
	Date       string                 `json:"date"`
	Title      string                 `json:"title"`
	Updates    map[string]interface{} `json:"updates"`
}

func registerNotebookRoutes(r *gin.RouterGroup) {
	r.GET("/notebooks", listNotebooks)
	r.POST("/notebooks", createNotebook)
	r.PATCH("/notebooks/:id", updateNotebook)
	r.DELETE("/notebooks/:id", deleteNotebook)

	r.GET("/notebooks/:id/diaries", listDiaries)
	r.GET("/notebooks/:id/diaries/:date", findDiary)
	r.GET("/notebooks/:id/diary-dates", listDiaryDates)
	r.GET("/diaries/:id", getDiaryByID)
	r.POST("/diaries", createDiary)
	r.PATCH("/diaries/:id", updateDiary)
	r.DELETE("/diaries/:id", deleteDiary)

	r.GET("/notebooks/:id/tags", listDiaryTags)
	r.POST("/notebooks/:id/tags", addDiaryTag)
	r.DELETE("/notebooks/:id/tags/:name", removeDiaryTag)
}

func getDiaryByID(c *gin.Context) {
	d, err := data.GetDiary(c.Param("id"))
	if err != nil {
		notFound(c, "日记不存在")
		return
	}
	OK(c, d)
}

func listNotebooks(c *gin.Context) {
	list, err := data.ListNotebooks()
	if err != nil {
		internal(c, "查询笔记本失败")
		return
	}
	OK(c, list)
}

func createNotebook(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "笔记本名称不能为空")
		return
	}
	n, err := data.CreateNotebook(strings.TrimSpace(req.Name))
	if err != nil {
		internal(c, "创建笔记本失败")
		return
	}
	OK(c, n)
}

func updateNotebook(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if req.Name != "" {
		if err := data.RenameNotebook(c.Param("id"), req.Name); err != nil {
			internal(c, "重命名失败")
			return
		}
	}
	if req.Status != "" {
		if err := data.UpdateNotebookStatus(c.Param("id"), req.Status); err != nil {
			internal(c, "更新状态失败")
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func deleteNotebook(c *gin.Context) {
	if err := data.DeleteNotebook(c.Param("id")); err != nil {
		internal(c, "删除笔记本失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listDiaries(c *gin.Context) {
	var list []*data.Diary
	var err error
	if tag := c.Query("tag"); tag != "" {
		list, err = data.ListDiariesByTag(c.Param("id"), tag)
	} else {
		list, err = data.ListDiariesByNotebook(c.Param("id"))
	}
	if err != nil {
		internal(c, "查询日记失败")
		return
	}
	OK(c, list)
}

func findDiary(c *gin.Context) {
	d, err := data.FindDiary(c.Param("id"), c.Param("date"))
	if err != nil {
		internal(c, "查询日记失败")
		return
	}
	OK(c, d) // 未找到时为 null,与旧语义一致
}

func listDiaryDates(c *gin.Context) {
	dates, err := data.ListDiaryDates(c.Param("id"))
	if err != nil {
		internal(c, "查询日期失败")
		return
	}
	OK(c, dates)
}

func createDiary(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || req.NotebookID == "" || req.Date == "" {
		badRequest(c, "笔记本与日期不能为空")
		return
	}
	d, err := data.CreateDiary(req.NotebookID, req.Date, req.Title)
	if err != nil {
		internal(c, "创建日记失败")
		return
	}
	OK(c, d)
}

func updateDiary(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Updates == nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.UpdateDiary(c.Param("id"), req.Updates); err != nil {
		internal(c, "更新日记失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func deleteDiary(c *gin.Context) {
	if err := data.DeleteDiary(c.Param("id")); err != nil {
		internal(c, "删除日记失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listDiaryTags(c *gin.Context) {
	tags, err := data.ListDiaryTags(c.Param("id"))
	if err != nil {
		internal(c, "查询标签失败")
		return
	}
	OK(c, tags)
}

func addDiaryTag(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "标签名不能为空")
		return
	}
	if err := data.AddDiaryTag(c.Param("id"), strings.TrimSpace(req.Name)); err != nil {
		internal(c, "添加标签失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func removeDiaryTag(c *gin.Context) {
	if err := data.RemoveDiaryTag(c.Param("id"), c.Param("name")); err != nil {
		internal(c, "删除标签失败")
		return
	}
	OK(c, gin.H{"ok": true})
}
