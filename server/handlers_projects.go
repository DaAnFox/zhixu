package server

import (
	"strings"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type projectReq struct {
	Name   string `json:"name"`
	Status string `json:"status"`
}

type taskReq struct {
	ProjectID string                 `json:"projectId"`
	Name      string                 `json:"name"`
	Updates   map[string]interface{} `json:"updates"`
	Date      string                 `json:"date"`
	Text      string                 `json:"text"`
}

func registerProjectRoutes(r *gin.RouterGroup) {
	r.GET("/projects", listProjects)
	r.POST("/projects", createProject)
	r.PATCH("/projects/:id", updateProject)
	r.DELETE("/projects/:id", deleteProject)
}

func registerTaskRoutes(r *gin.RouterGroup) {
	r.GET("/projects/:id/tasks", listTasks)
	r.POST("/tasks", createTask)
	r.PATCH("/tasks/:id", updateTask)
	r.DELETE("/tasks/:id", deleteTask)
	r.POST("/tasks/:id/follow-ups", addFollowUp)
}

func listProjects(c *gin.Context) {
	list, err := data.ListProjects()
	if err != nil {
		internal(c, "查询项目失败")
		return
	}
	OK(c, list)
}

func createProject(c *gin.Context) {
	var req projectReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "项目名称不能为空")
		return
	}
	p, err := data.CreateProject(strings.TrimSpace(req.Name))
	if err != nil {
		internal(c, "创建项目失败")
		return
	}
	OK(c, p)
}

func updateProject(c *gin.Context) {
	id := c.Param("id")
	var req projectReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if req.Name != "" {
		if err := data.RenameProject(id, req.Name); err != nil {
			internal(c, "重命名失败")
			return
		}
	}
	if req.Status != "" {
		if err := data.UpdateProjectStatus(id, req.Status); err != nil {
			internal(c, "更新状态失败")
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func deleteProject(c *gin.Context) {
	if err := data.DeleteProject(c.Param("id")); err != nil {
		internal(c, "删除项目失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listTasks(c *gin.Context) {
	list, err := data.ListTasks(c.Param("id"))
	if err != nil {
		internal(c, "查询任务失败")
		return
	}
	OK(c, list)
}

func createTask(c *gin.Context) {
	var req taskReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "任务名称不能为空")
		return
	}
	t, err := data.CreateTask(req.ProjectID, strings.TrimSpace(req.Name))
	if err != nil {
		internal(c, "创建任务失败")
		return
	}
	OK(c, t)
}

func updateTask(c *gin.Context) {
	var req taskReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.UpdateTask(c.Param("id"), req.Updates); err != nil {
		internal(c, "更新任务失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func deleteTask(c *gin.Context) {
	if err := data.DeleteTask(c.Param("id")); err != nil {
		internal(c, "删除任务失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func addFollowUp(c *gin.Context) {
	var req taskReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Date == "" {
		badRequest(c, "跟进日期不能为空")
		return
	}
	f, err := data.AddFollowUp(c.Param("id"), req.Date, req.Text)
	if err != nil {
		internal(c, "新增跟进失败")
		return
	}
	OK(c, f)
}
