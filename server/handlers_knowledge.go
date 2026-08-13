package server

import (
	"strings"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type knowledgeReq struct {
	Name       string                 `json:"name"`
	ParentID   *string                `json:"parentId"`
	SortOrder  int                    `json:"sortOrder"`
	CategoryID string                 `json:"categoryId"`
	Title      string                 `json:"title"`
	Updates    map[string]interface{} `json:"updates"`
	SourceID   string                 `json:"sourceId"`
	TargetID   string                 `json:"targetId"`
	Context    string                 `json:"context"`
	Book       string                 `json:"book"`
}

type reorderReq struct {
	Book       string   `json:"book"`
	ParentID   string   `json:"parentId"`
	CategoryID string   `json:"categoryId"`
	IDs        []string `json:"ids"`
}

func registerKnowledgeRoutes(r *gin.RouterGroup) {
	r.GET("/knowledge/categories", listKnowledgeCategories)
	r.POST("/knowledge/categories", createKnowledgeCategory)
	r.PATCH("/knowledge/categories/:id", updateKnowledgeCategory)
	r.DELETE("/knowledge/categories/:id", deleteKnowledgeCategory)

	r.GET("/knowledge/categories/:id/documents", listCategoryDocuments)
	r.GET("/knowledge/documents", listAllDocuments)
	r.GET("/knowledge/documents/:id", getKnowledgeDocument)
	r.POST("/knowledge/documents", createKnowledgeDocument)
	r.PATCH("/knowledge/documents/:id", updateKnowledgeDocument)
	r.DELETE("/knowledge/documents/:id", deleteKnowledgeDocument)

	r.GET("/knowledge/documents/:id/backlinks", listBacklinks)
	r.POST("/backlinks", addBacklink)
	r.PATCH("/knowledge/tree/order", reorderTree)
}

func listKnowledgeCategories(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	list, err := data.ListKnowledgeCategories(book)
	if err != nil {
		internal(c, "查询分类失败")
		return
	}
	OK(c, list)
}

func createKnowledgeCategory(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "分类名称不能为空")
		return
	}
	if req.Book == "" {
		req.Book = "work"
	}
	cat, err := data.CreateKnowledgeCategory(strings.TrimSpace(req.Name), req.ParentID, req.Book)
	if err != nil {
		badRequest(c, err.Error())
		return
	}
	OK(c, cat)
}

func updateKnowledgeCategory(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	id := c.Param("id")
	if req.Name != "" {
		if err := data.RenameKnowledgeCategory(id, req.Name); err != nil {
			internal(c, "重命名失败")
			return
		}
	}
	if req.SortOrder != 0 {
		if err := data.UpdateCategorySortOrder(id, req.SortOrder); err != nil {
			internal(c, "更新排序失败")
			return
		}
	}
	if req.ParentID != nil {
		if err := data.MoveKnowledgeCategory(id, req.ParentID); err != nil {
			badRequest(c, err.Error())
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func reorderTree(c *gin.Context) {
	var req reorderReq
	if err := c.ShouldBindJSON(&req); err != nil || len(req.IDs) == 0 {
		badRequest(c, "请求格式错误")
		return
	}
	if req.CategoryID != "" {
		if err := data.ReorderDocuments(req.CategoryID, req.IDs); err != nil {
			badRequest(c, err.Error())
			return
		}
	} else {
		if err := data.ReorderTree(req.Book, req.ParentID, req.IDs); err != nil {
			badRequest(c, err.Error())
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func deleteKnowledgeCategory(c *gin.Context) {
	if err := data.DeleteKnowledgeCategory(c.Param("id")); err != nil {
		internal(c, "删除分类失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listCategoryDocuments(c *gin.Context) {
	list, err := data.ListKnowledgeDocuments(c.Param("id"))
	if err != nil {
		internal(c, "查询文档失败")
		return
	}
	OK(c, list)
}

func listAllDocuments(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	list, err := data.ListAllKnowledgeDocuments(book)
	if err != nil {
		internal(c, "查询文档失败")
		return
	}
	OK(c, list)
}

func getKnowledgeDocument(c *gin.Context) {
	d, err := data.GetKnowledgeDocument(c.Param("id"))
	if err != nil {
		internal(c, "查询文档失败")
		return
	}
	OK(c, d)
}

func createKnowledgeDocument(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || req.CategoryID == "" || strings.TrimSpace(req.Title) == "" {
		badRequest(c, "分类与标题不能为空")
		return
	}
	d, err := data.CreateKnowledgeDocument(req.CategoryID, strings.TrimSpace(req.Title))
	if err != nil {
		internal(c, "创建文档失败")
		return
	}
	OK(c, d)
}

func updateKnowledgeDocument(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Updates == nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.UpdateKnowledgeDocument(c.Param("id"), req.Updates); err != nil {
		internal(c, "更新文档失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func deleteKnowledgeDocument(c *gin.Context) {
	if err := data.DeleteKnowledgeDocument(c.Param("id")); err != nil {
		internal(c, "删除文档失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listBacklinks(c *gin.Context) {
	list, err := data.ListBacklinks(c.Param("id"))
	if err != nil {
		internal(c, "查询反链失败")
		return
	}
	OK(c, list)
}

func addBacklink(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || req.SourceID == "" || req.TargetID == "" {
		badRequest(c, "sourceId 与 targetId 不能为空")
		return
	}
	if err := data.AddBacklink(req.SourceID, req.TargetID, req.Context); err != nil {
		internal(c, "添加反链失败")
		return
	}
	OK(c, gin.H{"ok": true})
}
