package data

import (
	"time"
)

// 数据类型定义（与 PRD 数据结构一致）

type Project struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Status    string    `json:"status"` // "active" | "achieved" | "closed"
	CreatedAt time.Time `json:"createdAt"`
	SortOrder int       `json:"sortOrder"`
}

type Task struct {
	ID          string     `json:"id"`
	ProjectID   string     `json:"projectId"`
	Name        string     `json:"name"`
	Priority    string     `json:"priority"` // "high" | "medium" | "low"
	Status      string     `json:"status"`   // "todo" | "in_progress" | "done" | "paused" | "abandoned"
	DueDate     *string    `json:"dueDate"`  // "YYYY-MM-DD" or null
	Description string     `json:"description"`
	Assignee    *string    `json:"assignee"` // 负责人,可空
	FollowUps   []FollowUp `json:"followUps"`
	CreatedAt   time.Time  `json:"createdAt"`
	UpdatedAt   time.Time  `json:"updatedAt"`
}

type FollowUp struct {
	ID   string `json:"id"`
	Date string `json:"date"` // "YYYY-MM-DD"
	Text string `json:"text"`
}

// ── 个人笔记 ──

type Notebook struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Status    string    `json:"status"` // "open" | "closed"
	CreatedAt time.Time `json:"createdAt"`
	SortOrder int       `json:"sortOrder"`
}

type Diary struct {
	ID         string    `json:"id"`
	NotebookID string    `json:"notebookId"`
	Date       string    `json:"date"` // "YYYY-MM-DD"
	Title      string    `json:"title"`
	Weather    *string   `json:"weather"` // "sunny" | "cloudy" | "rainy" | null
	Mood       *string   `json:"mood"`    // "happy" | "calm" | "sad" | null
	Content    string    `json:"content"` // 富文本 HTML
	Tags       []string  `json:"tags"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

// ── 内容沉淀 ──

type KnowledgeCategory struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	ParentID  *string `json:"parentId"` // null = 一级
	Level     int    `json:"level"`     // 1 | 2 | 3
	SortOrder int    `json:"sortOrder"`
}

type KnowledgeDocument struct {
	ID         string    `json:"id"`
	CategoryID string    `json:"categoryId"`
	Title      string    `json:"title"`
	Content    string    `json:"content"` // 富文本 HTML
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

type Backlink struct {
	SourceDocID string `json:"sourceDocId"`
	TargetDocID string `json:"targetDocId"`
	Context     string `json:"context"`
	SourceTitle string `json:"sourceTitle"`
}
