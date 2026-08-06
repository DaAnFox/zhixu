package main

import (
	"context"
	"sync"
	"time"

	"zhixu/data"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// App struct
type App struct {
	ctx context.Context
	windowVisible bool
	windowMu      sync.Mutex
}

// NewApp creates a new App application struct
func NewApp() *App {
	return &App{windowVisible: true}
}

// startup initializes the app
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	// Initialize database
	if err := data.InitDB(); err != nil {
		println("DB init error:", err.Error())
	} else {
		// 启动时清理历史空日记（误触日历产生的跨天空日志）
		today := time.Now().Format("2006-01-02")
		if err := data.CleanAllEmptyDiaries(today); err != nil {
			println("clean empty diaries error:", err.Error())
		}
	}
	// 注册显示/隐藏窗口系统热键（默认 Ctrl+Shift+X，窗口隐藏后仍可恢复）
	mods, vk := keyToModsVk([]string{"ctrl", "shift", "x"})
	if err := registerWindowHotkey(mods, vk, a.ToggleWindow); err != nil {
		println("register hotkey error:", err.Error())
	}
}

// shutdown closes database
func (a *App) shutdown(ctx context.Context) {
	unregisterWindowHotkey()
	data.Close()
}

// ToggleWindow 切换主窗口显示/隐藏（供快捷键使用）
func (a *App) ToggleWindow() {
	a.windowMu.Lock()
	defer a.windowMu.Unlock()
	if a.windowVisible {
		runtime.WindowHide(a.ctx)
		a.windowVisible = false
	} else {
		runtime.WindowShow(a.ctx)
		a.windowVisible = true
	}
}

// SetWindowHotkey 更新显示/隐藏窗口热键（设置页修改后调用）
func (a *App) SetWindowHotkey(keys []string) error {
	mods, vk := keyToModsVk(keys)
	if vk == 0 || mods == 0 {
		unregisterWindowHotkey()
		return nil
	}
	return registerWindowHotkey(mods, vk, a.ToggleWindow)
}

// ── Project methods ──

func (a *App) CreateProject(name string) (*data.Project, error) {
	return data.CreateProject(name)
}

func (a *App) ListProjects() ([]*data.Project, error) {
	return data.ListProjects()
}

func (a *App) UpdateProjectStatus(id, status string) error {
	return data.UpdateProjectStatus(id, status)
}

func (a *App) RenameProject(id, name string) error {
	return data.RenameProject(id, name)
}

func (a *App) DeleteProject(id string) error {
	return data.DeleteProject(id)
}

// ── Task methods ──

func (a *App) CreateTask(projectID, name string) (*data.Task, error) {
	return data.CreateTask(projectID, name)
}

func (a *App) ListTasks(projectID string) ([]*data.Task, error) {
	return data.ListTasks(projectID)
}

func (a *App) UpdateTask(id string, updates map[string]interface{}) error {
	return data.UpdateTask(id, updates)
}

func (a *App) DeleteTask(id string) error {
	return data.DeleteTask(id)
}

// ── FollowUp methods ──

func (a *App) AddFollowUp(taskID, date, text string) (*data.FollowUp, error) {
	return data.AddFollowUp(taskID, date, text)
}

// ── Notebook methods ──

func (a *App) CreateNotebook(name string) (*data.Notebook, error) {
	return data.CreateNotebook(name)
}

func (a *App) ListNotebooks() ([]*data.Notebook, error) {
	return data.ListNotebooks()
}

func (a *App) UpdateNotebookStatus(id, status string) error {
	return data.UpdateNotebookStatus(id, status)
}

func (a *App) RenameNotebook(id, name string) error {
	return data.RenameNotebook(id, name)
}

func (a *App) DeleteNotebook(id string) error {
	return data.DeleteNotebook(id)
}

// DeleteDiary 物理删除单篇日记
func (a *App) DeleteDiary(id string) error {
	return data.DeleteDiary(id)
}

// ── Diary methods ──

// FindDiary 查询指定笔记本和日期的日记，不存在返回 nil
func (a *App) FindDiary(notebookID, date string) (*data.Diary, error) {
	d, err := data.FindDiary(notebookID, date)
	if err != nil {
		return nil, nil // 查不到时返回 nil，不报错
	}
	return d, nil
}

// CreateDiary 创建新日记（前端在用户输入内容后主动调用）
func (a *App) CreateDiary(notebookID, date, title string) (*data.Diary, error) {
	return data.CreateDiary(notebookID, date, title)
}

func (a *App) UpdateDiary(id string, updates map[string]interface{}) error {
	return data.UpdateDiary(id, updates)
}

func (a *App) ListDiariesByNotebook(notebookID string) ([]*data.Diary, error) {
	return data.ListDiariesByNotebook(notebookID)
}

func (a *App) ListDiariesByTag(notebookID, tag string) ([]*data.Diary, error) {
	return data.ListDiariesByTag(notebookID, tag)
}

func (a *App) ListDiaryDates(notebookID string) ([]string, error) {
	return data.ListDiaryDates(notebookID)
}

// ── Diary Tag methods ──

func (a *App) AddDiaryTag(notebookID, name string) error {
	return data.AddDiaryTag(notebookID, name)
}

func (a *App) RemoveDiaryTag(notebookID, name string) error {
	return data.RemoveDiaryTag(notebookID, name)
}

func (a *App) ListDiaryTags(notebookID string) ([]string, error) {
	return data.ListDiaryTags(notebookID)
}

// ── Knowledge Category methods ──

func (a *App) CreateKnowledgeCategory(name string, parentID *string) (*data.KnowledgeCategory, error) {
	return data.CreateKnowledgeCategory(name, parentID)
}

func (a *App) ListKnowledgeCategories() ([]*data.KnowledgeCategory, error) {
	return data.ListKnowledgeCategories()
}

func (a *App) RenameKnowledgeCategory(id, name string) error {
	return data.RenameKnowledgeCategory(id, name)
}

func (a *App) UpdateCategorySortOrder(id string, sortOrder int) error {
	return data.UpdateCategorySortOrder(id, sortOrder)
}

func (a *App) DeleteKnowledgeCategory(id string) error {
	return data.DeleteKnowledgeCategory(id)
}

// ── Knowledge Document methods ──

func (a *App) CreateKnowledgeDocument(categoryID, title string) (*data.KnowledgeDocument, error) {
	return data.CreateKnowledgeDocument(categoryID, title)
}

func (a *App) ListKnowledgeDocuments(categoryID string) ([]*data.KnowledgeDocument, error) {
	return data.ListKnowledgeDocuments(categoryID)
}

func (a *App) ListAllKnowledgeDocuments() ([]*data.KnowledgeDocument, error) {
	return data.ListAllKnowledgeDocuments()
}

func (a *App) GetKnowledgeDocument(id string) (*data.KnowledgeDocument, error) {
	return data.GetKnowledgeDocument(id)
}

func (a *App) UpdateKnowledgeDocument(id string, updates map[string]interface{}) error {
	return data.UpdateKnowledgeDocument(id, updates)
}

func (a *App) DeleteKnowledgeDocument(id string) error {
	return data.DeleteKnowledgeDocument(id)
}

// ── Backlink methods ──

func (a *App) AddBacklink(sourceID, targetID, context string) error {
	return data.AddBacklink(sourceID, targetID, context)
}

func (a *App) ListBacklinks(targetDocID string) ([]data.Backlink, error) {
	return data.ListBacklinks(targetDocID)
}

// ── Settings methods ──

func (a *App) GetSetting(key string) (string, error) {
	return data.GetSetting(key)
}

func (a *App) SetSetting(key, value string) error {
	return data.SetSetting(key, value)
}
