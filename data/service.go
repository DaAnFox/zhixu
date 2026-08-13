package data

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
)

// --- Project CRUD ---

func CreateProject(name string) (*Project, error) {
	p := &Project{
		ID:        uuid.New().String(),
		Name:      name,
		Status:    "active",
		CreatedAt: time.Now(),
	}
	_, err := db.Exec(
		"INSERT INTO projects (id, name, status, created_at, sort_order) VALUES (?, ?, ?, ?, ?)",
		p.ID, p.Name, p.Status, p.CreatedAt.Format(time.RFC3339), 0,
	)
	if err != nil {
		return nil, fmt.Errorf("create project: %w", err)
	}
	return p, nil
}

func ListProjects() ([]*Project, error) {
	rows, err := db.Query("SELECT id, name, status, created_at, sort_order FROM projects ORDER BY sort_order ASC, created_at ASC")
	if err != nil {
		return nil, fmt.Errorf("list projects: %w", err)
	}
	defer rows.Close()

	projects := make([]*Project, 0)
	for rows.Next() {
		p := &Project{}
		var createdAt string
		if err := rows.Scan(&p.ID, &p.Name, &p.Status, &createdAt, &p.SortOrder); err != nil {
			return nil, fmt.Errorf("scan project: %w", err)
		}
		p.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		projects = append(projects, p)
	}
	return projects, nil
}

func UpdateProjectStatus(id, status string) error {
	_, err := db.Exec("UPDATE projects SET status = ? WHERE id = ?", status, id)
	return err
}

func RenameProject(id, name string) error {
	_, err := db.Exec("UPDATE projects SET name = ? WHERE id = ?", name, id)
	return err
}

func DeleteProject(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	if _, err = tx.Exec("DELETE FROM follow_ups WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)", id); err != nil {
		return fmt.Errorf("delete follow_ups: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM tasks WHERE project_id = ?", id); err != nil {
		return fmt.Errorf("delete tasks: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM projects WHERE id = ?", id); err != nil {
		return fmt.Errorf("delete project: %w", err)
	}
	return tx.Commit()
}

// --- Task CRUD ---

func CreateTask(projectID, name string) (*Task, error) {
	t := &Task{
		ID:        uuid.New().String(),
		ProjectID: projectID,
		Name:      name,
		Priority:  "medium",
		Status:    "todo",
		FollowUps: []FollowUp{},
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}
	_, err := db.Exec(
		"INSERT INTO tasks (id, project_id, name, priority, status, due_date, description, assignee, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		t.ID, t.ProjectID, t.Name, t.Priority, t.Status, nil, "", nil, t.CreatedAt.Format(time.RFC3339), t.UpdatedAt.Format(time.RFC3339),
	)
	if err != nil {
		return nil, fmt.Errorf("create task: %w", err)
	}
	return t, nil
}

func ListTasks(projectID string) ([]*Task, error) {
	rows, err := db.Query(
		"SELECT id, project_id, name, priority, status, due_date, description, assignee, created_at, updated_at FROM tasks WHERE project_id = ? ORDER BY created_at ASC",
		projectID,
	)
	if err != nil {
		return nil, fmt.Errorf("list tasks: %w", err)
	}
	defer rows.Close()

	tasks := make([]*Task, 0)
	for rows.Next() {
		t := &Task{}
		var createdAt, updatedAt string
		var dueDate, assignee sql.NullString
		if err := rows.Scan(&t.ID, &t.ProjectID, &t.Name, &t.Priority, &t.Status, &dueDate, &t.Description, &assignee, &createdAt, &updatedAt); err != nil {
			return nil, fmt.Errorf("scan task: %w", err)
		}
		t.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		t.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
		if dueDate.Valid {
			t.DueDate = &dueDate.String
		}
		if assignee.Valid {
			t.Assignee = &assignee.String
		}
		t.FollowUps, _ = ListFollowUps(t.ID)
		if t.FollowUps == nil {
			t.FollowUps = []FollowUp{}
		}
		tasks = append(tasks, t)
	}
	return tasks, nil
}

func UpdateTask(taskID string, updates map[string]interface{}) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	now := time.Now().Format(time.RFC3339)
	if _, err = tx.Exec("UPDATE tasks SET updated_at = ? WHERE id = ?", now, taskID); err != nil {
		return fmt.Errorf("update updated_at: %w", err)
	}

	for k, v := range updates {
		var q string
		switch k {
		case "name":
			q = "UPDATE tasks SET name = ?, updated_at = ? WHERE id = ?"
		case "priority":
			q = "UPDATE tasks SET priority = ?, updated_at = ? WHERE id = ?"
		case "status":
			q = "UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?"
		case "dueDate":
			q = "UPDATE tasks SET due_date = ?, updated_at = ? WHERE id = ?"
		case "description":
			q = "UPDATE tasks SET description = ?, updated_at = ? WHERE id = ?"
		case "assignee":
			q = "UPDATE tasks SET assignee = ?, updated_at = ? WHERE id = ?"
		default:
			continue
		}
		if _, err := tx.Exec(q, v, now, taskID); err != nil {
			return fmt.Errorf("update %s: %w", k, err)
		}
	}
	return tx.Commit()
}

func DeleteTask(taskID string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	if _, err = tx.Exec("DELETE FROM follow_ups WHERE task_id = ?", taskID); err != nil {
		return fmt.Errorf("delete follow_ups: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM tasks WHERE id = ?", taskID); err != nil {
		return fmt.Errorf("delete task: %w", err)
	}
	return tx.Commit()
}

// --- FollowUp CRUD ---

func ListFollowUps(taskID string) ([]FollowUp, error) {
	rows, err := db.Query("SELECT id, date, text FROM follow_ups WHERE task_id = ? ORDER BY date DESC, id DESC", taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []FollowUp
	for rows.Next() {
		f := FollowUp{}
		if err := rows.Scan(&f.ID, &f.Date, &f.Text); err != nil {
			return nil, err
		}
		items = append(items, f)
	}
	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("rows iteration: %w", err)
	}
	return items, nil
}

func AddFollowUp(taskID, date, text string) (*FollowUp, error) {
	f := &FollowUp{
		ID:   uuid.New().String(),
		Date: date,
		Text: text,
	}
	_, err := db.Exec("INSERT INTO follow_ups (id, task_id, date, text) VALUES (?, ?, ?, ?)",
		f.ID, taskID, f.Date, f.Text)
	if err != nil {
		return nil, err
	}
	return f, nil
}

// ── Notebook CRUD ──

func CreateNotebook(name string) (*Notebook, error) {
	n := &Notebook{
		ID:        uuid.New().String(),
		Name:      name,
		Status:    "open",
		CreatedAt: time.Now(),
	}
	_, err := db.Exec("INSERT INTO notebooks (id, name, status, created_at, sort_order) VALUES (?, ?, ?, ?, ?)",
		n.ID, n.Name, n.Status, n.CreatedAt.Format(time.RFC3339), 0)
	if err != nil {
		return nil, fmt.Errorf("create notebook: %w", err)
	}
	return n, nil
}

func ListNotebooks() ([]*Notebook, error) {
	rows, err := db.Query("SELECT id, name, status, created_at, sort_order FROM notebooks ORDER BY sort_order ASC, created_at ASC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]*Notebook, 0)
	for rows.Next() {
		n := &Notebook{}
		var ca string
		if err := rows.Scan(&n.ID, &n.Name, &n.Status, &ca, &n.SortOrder); err != nil {
			return nil, err
		}
		n.CreatedAt, _ = time.Parse(time.RFC3339, ca)
		list = append(list, n)
	}
	return list, nil
}

func UpdateNotebookStatus(id, status string) error {
	_, err := db.Exec("UPDATE notebooks SET status = ? WHERE id = ?", status, id)
	return err
}

func RenameNotebook(id, name string) error {
	_, err := db.Exec("UPDATE notebooks SET name = ? WHERE id = ?", name, id)
	return err
}

// DeleteDiary 物理删除单篇日记
func DeleteDiary(id string) error {
	_, err := db.Exec("DELETE FROM diaries WHERE id = ?", id)
	if err != nil {
		return fmt.Errorf("delete diary: %w", err)
	}
	_ = DeleteSnapshot("diary", id)
	return nil
}

func DeleteNotebook(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	if _, err = tx.Exec("DELETE FROM diary_tags WHERE notebook_id = ?", id); err != nil {
		return fmt.Errorf("delete diary_tags: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM diaries WHERE notebook_id = ?", id); err != nil {
		return fmt.Errorf("delete diaries: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM notebooks WHERE id = ?", id); err != nil {
		return fmt.Errorf("delete notebook: %w", err)
	}
	return tx.Commit()
}

// ── Diary CRUD ──

// FindDiary 查询指定笔记本和日期的日记，不存在返回 nil（不自动创建）
func FindDiary(notebookID, date string) (*Diary, error) {
	return findDiary(notebookID, date)
}

// GetDiary 按 id 查询单篇日记(供搜索结果跳转)。
func GetDiary(id string) (*Diary, error) {
	rows, err := db.Query("SELECT id, notebook_id, date, title, weather, mood, content, tags, created_at, updated_at FROM diaries WHERE id = ?", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list, err := scanDiaries(rows)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, fmt.Errorf("diary not found: %s", id)
	}
	return list[0], nil
}

// CreateDiary 创建一篇新日记（仅由前端在用户输入内容后主动调用）
func CreateDiary(notebookID, date, title string) (*Diary, error) {
	t := time.Now()
	d := &Diary{
		ID:         uuid.New().String(),
		NotebookID: notebookID,
		Date:       date,
		Title:      title,
		Content:    "",
		Tags:       []string{},
		CreatedAt:  t,
		UpdatedAt:  t,
	}
	_, err := db.Exec("INSERT INTO diaries (id, notebook_id, date, title, weather, mood, content, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		d.ID, d.NotebookID, d.Date, d.Title, nil, nil, d.Content, "[]", d.CreatedAt.Format(time.RFC3339), d.UpdatedAt.Format(time.RFC3339))
	if err != nil {
		return nil, fmt.Errorf("create diary: %w", err)
	}
	return d, nil
}

func findDiary(notebookID, date string) (*Diary, error) {
	row := db.QueryRow("SELECT id, notebook_id, date, title, weather, mood, content, tags, created_at, updated_at FROM diaries WHERE notebook_id = ? AND date = ?", notebookID, date)
	d := &Diary{}
	var weather, mood sql.NullString
	var tags, ca, ua string
	if err := row.Scan(&d.ID, &d.NotebookID, &d.Date, &d.Title, &weather, &mood, &d.Content, &tags, &ca, &ua); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}
	if weather.Valid { d.Weather = &weather.String }
	if mood.Valid { d.Mood = &mood.String }
	d.CreatedAt, _ = time.Parse(time.RFC3339, ca)
	d.UpdatedAt, _ = time.Parse(time.RFC3339, ua)
	// Parse tags JSON
	json.Unmarshal([]byte(tags), &d.Tags)
	return d, nil
}

// stripHTML 粗略去除 HTML 标签和常见实体，用于判断内容是否为空
func stripHTML(s string) string {
	// 替换常见 HTML 实体为空格
	entityReplacer := strings.NewReplacer(
		"&nbsp;", " ",
		"&ensp;", " ",
		"&emsp;", " ",
		"&thinsp;", " ",
		"&zwnj;", "",
		"&zwj;", "",
		"&amp;", "&",
		"&lt;", "<",
		"&gt;", ">",
		"&quot;", `"`,
		"&apos;", "'",
	)
	s = entityReplacer.Replace(s)

	var b strings.Builder
	inTag := false
	for _, r := range s {
		switch r {
		case '<':
			inTag = true
		case '>':
			inTag = false
		default:
			if !inTag {
				b.WriteRune(r)
			}
		}
	}
	return b.String()
}

// IsDiaryContentEmpty 判断日记正文（HTML）剥离标签与实体后是否为空。
// 判空唯一标准：正文无可见字符即视为空（标题不参与判空）。
func IsDiaryContentEmpty(content string) bool {
	return strings.TrimSpace(stripHTML(content)) == ""
}

func UpdateDiary(id string, updates map[string]interface{}) error {
	// 规则：如果 content 更新为空（用户清空了编辑器），历史日记直接删除；
	// 今天的日记保留空记录（今天的空日志需要显示在日期树/标签树上）。
	if content, ok := updates["content"].(string); ok {
		if IsDiaryContentEmpty(content) {
			var date string
			err := db.QueryRow("SELECT date FROM diaries WHERE id = ?", id).Scan(&date)
			if err != nil {
				return fmt.Errorf("query diary date: %w", err)
			}
			if date != time.Now().Format("2006-01-02") {
				return DeleteDiary(id)
			}
		}
	}

	// 正文加密落库(空串/未启用加密时原样返回)
	var plainContent string
	if plain, ok := updates["content"].(string); ok {
		plainContent = plain
		enc, err := EncryptContent(plain)
		if err != nil {
			return err
		}
		updates["content"] = enc
	}

	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	now := time.Now().Format(time.RFC3339)
	if _, err = tx.Exec("UPDATE diaries SET updated_at = ? WHERE id = ?", now, id); err != nil {
		return fmt.Errorf("update updated_at: %w", err)
	}
	for k, v := range updates {
		var q string
		switch k {
		case "title":
			q = "UPDATE diaries SET title = ?, updated_at = ? WHERE id = ?"
		case "content":
			q = "UPDATE diaries SET content = ?, updated_at = ? WHERE id = ?"
		case "weather":
			q = "UPDATE diaries SET weather = ?, updated_at = ? WHERE id = ?"
		case "mood":
			q = "UPDATE diaries SET mood = ?, updated_at = ? WHERE id = ?"
		case "tags":
			b, _ := json.Marshal(v)
			q = "UPDATE diaries SET tags = ?, updated_at = ? WHERE id = ?"
			v = string(b)
		default:
			continue
		}
		if _, err = tx.Exec(q, v, now, id); err != nil {
			return fmt.Errorf("update %s: %w", k, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit diary: %w", err)
	}
	// 同步检索快照(内容或标题变更)
	if plainContent != "" || updates["title"] != nil {
		_ = syncDiarySnapshot(id, plainContent, updates["title"])
	}
	return nil
}

func ListDiariesByNotebook(notebookID string) ([]*Diary, error) {
	rows, err := db.Query("SELECT id, notebook_id, date, title, weather, mood, content, tags, created_at, updated_at FROM diaries WHERE notebook_id = ? ORDER BY date DESC", notebookID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanDiaries(rows)
}

func ListDiariesByTag(notebookID, tag string) ([]*Diary, error) {
	rows, err := db.Query("SELECT id, notebook_id, date, title, weather, mood, content, tags, created_at, updated_at FROM diaries WHERE notebook_id = ? AND EXISTS (SELECT 1 FROM json_each(tags) WHERE value = ?) ORDER BY date DESC", notebookID, tag)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanDiaries(rows)
}

func ListDiaryDates(notebookID string) ([]string, error) {
	rows, err := db.Query("SELECT date FROM diaries WHERE notebook_id = ? ORDER BY date ASC", notebookID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	dates := make([]string, 0)
	for rows.Next() {
		var d string
		rows.Scan(&d)
		dates = append(dates, d)
	}
	return dates, nil
}

// CleanEmptyDiaries 清理指定笔记本中日期早于 today 的空日记（正文为空）。
// 今天的空日记不清理（用户可能正在编辑）。返回清理的条数。
func CleanEmptyDiaries(notebookID, today string) (int, error) {
	rows, err := db.Query("SELECT id, content FROM diaries WHERE notebook_id = ? AND date < ?", notebookID, today)
	if err != nil {
		return 0, fmt.Errorf("query empty diaries: %w", err)
	}
	var toDelete []string
	for rows.Next() {
		var id, content string
		if err := rows.Scan(&id, &content); err != nil {
			rows.Close()
			return 0, fmt.Errorf("scan diary: %w", err)
		}
		if IsDiaryContentEmpty(content) {
			toDelete = append(toDelete, id)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("rows iteration: %w", err)
	}
	for _, id := range toDelete {
		if err := DeleteDiary(id); err != nil {
			return 0, fmt.Errorf("delete empty diary %s: %w", id, err)
		}
	}
	return len(toDelete), nil
}

// CleanAllEmptyDiaries 遍历所有笔记本，清理历史空日记（date < today 且正文为空）。
func CleanAllEmptyDiaries(today string) error {
	notebooks, err := ListNotebooks()
	if err != nil {
		return fmt.Errorf("list notebooks: %w", err)
	}
	for _, n := range notebooks {
		if _, err := CleanEmptyDiaries(n.ID, today); err != nil {
			return fmt.Errorf("clean notebook %s: %w", n.ID, err)
		}
	}
	return nil
}

func scanDiaries(rows *sql.Rows) ([]*Diary, error) {
	list := make([]*Diary, 0)
	for rows.Next() {
		d := &Diary{}
		var weather, mood sql.NullString
		var tags, ca, ua string
		if err := rows.Scan(&d.ID, &d.NotebookID, &d.Date, &d.Title, &weather, &mood, &d.Content, &tags, &ca, &ua); err != nil {
			return nil, err
		}
		if weather.Valid { d.Weather = &weather.String }
		if mood.Valid { d.Mood = &mood.String }
		d.CreatedAt, _ = time.Parse(time.RFC3339, ca)
		d.UpdatedAt, _ = time.Parse(time.RFC3339, ua)
		json.Unmarshal([]byte(tags), &d.Tags)
		if d.Tags == nil { d.Tags = []string{} }
		if plain, err := DecryptContent(d.Content); err == nil {
			d.Content = plain
		}
		list = append(list, d)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("rows iteration: %w", err)
	}
	return list, nil
}

// ── Tag CRUD ──

func AddDiaryTag(notebookID, name string) error {
	_, err := db.Exec("INSERT OR IGNORE INTO diary_tags (id, notebook_id, name) VALUES (?, ?, ?)", uuid.New().String(), notebookID, name)
	return err
}

func RemoveDiaryTag(notebookID, name string) error {
	_, err := db.Exec("DELETE FROM diary_tags WHERE notebook_id = ? AND name = ?", notebookID, name)
	return err
}

func ListDiaryTags(notebookID string) ([]string, error) {
	rows, err := db.Query("SELECT name FROM diary_tags WHERE notebook_id = ? ORDER BY name ASC", notebookID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]string, 0)
	for rows.Next() {
		var n string
		rows.Scan(&n)
		list = append(list, n)
	}
	return list, nil
}

// ── Knowledge Category CRUD ──

func CreateKnowledgeCategory(name string, parentID *string, book string) (*KnowledgeCategory, error) {
	if book == "" {
		book = "work"
	}
	if book != "work" && book != "study" && book != "life" {
		return nil, fmt.Errorf("invalid book: %s", book)
	}
	var level int
	if parentID == nil {
		level = 1
	} else {
		var parentLevel int
		var parentBook string
		err := db.QueryRow("SELECT level, book FROM knowledge_categories WHERE id = ?", *parentID).Scan(&parentLevel, &parentBook)
		if err != nil {
			return nil, fmt.Errorf("parent not found: %w", err)
		}
		if parentBook != book {
			return nil, fmt.Errorf("cross-book parent not allowed")
		}
		level = parentLevel + 1
		if level > 3 {
			return nil, fmt.Errorf("max level 3 exceeded")
		}
	}
	cat := &KnowledgeCategory{
		ID: uuid.New().String(), Name: name, ParentID: parentID, Level: level,
		Book: book, SortOrder: 0,
	}
	_, err := db.Exec("INSERT INTO knowledge_categories (id, name, parent_id, level, sort_order, book) VALUES (?, ?, ?, ?, ?, ?)",
		cat.ID, cat.Name, parentID, level, 0, book)
	if err != nil {
		return nil, fmt.Errorf("create category: %w", err)
	}
	return cat, nil
}

func ListKnowledgeCategories(book string) ([]*KnowledgeCategory, error) {
	if book == "" {
		book = "work"
	}
	rows, err := db.Query("SELECT id, name, parent_id, level, sort_order, book, deleted_at, archived_at FROM knowledge_categories WHERE book = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_order ASC, name ASC", book)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]*KnowledgeCategory, 0)
	for rows.Next() {
		c := &KnowledgeCategory{}
		var pid, del, arc *string
		if err := rows.Scan(&c.ID, &c.Name, &pid, &c.Level, &c.SortOrder, &c.Book, &del, &arc); err != nil {
			return nil, err
		}
		c.ParentID, c.DeletedAt, c.ArchivedAt = pid, del, arc
		list = append(list, c)
	}
	return list, nil
}

func RenameKnowledgeCategory(id, name string) error {
	_, err := db.Exec("UPDATE knowledge_categories SET name = ? WHERE id = ?", name, id)
	return err
}

func UpdateCategorySortOrder(id string, sortOrder int) error {
	_, err := db.Exec("UPDATE knowledge_categories SET sort_order = ? WHERE id = ?", sortOrder, id)
	return err
}

// SoftDeleteKnowledgeCategory 移入回收站(级联子树);同步清理快捷引用
func SoftDeleteKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	// 在同一事务内递归收集所有后代分类 ID，避免开新事务导致状态不一致
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return fmt.Errorf("collect descendants: %w", err)
	}
	allIDs = append([]string{id}, allIDs...)
	now := time.Now().Format(time.RFC3339)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET deleted_at = ?, archived_at = NULL WHERE id = ?", now, cid); err != nil {
			return fmt.Errorf("soft delete category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET deleted_at = ?, archived_at = NULL WHERE category_id = ?", now, cid); err != nil {
			return fmt.Errorf("soft delete docs of %s: %w", cid, err)
		}
	}
	// 清理快捷访问引用(子树下所有文档)
	var docIDs []string
	for _, cid := range allIDs {
		rows, err := tx.Query("SELECT id FROM knowledge_documents WHERE category_id = ?", cid)
		if err != nil {
			return fmt.Errorf("collect docs for %s: %w", cid, err)
		}
		for rows.Next() {
			var did string
			if rows.Scan(&did) == nil {
				docIDs = append(docIDs, did)
			}
		}
		rows.Close()
	}
	for _, did := range docIDs {
		if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", did); err != nil {
			return fmt.Errorf("clean quick access: %w", err)
		}
	}
	return tx.Commit()
}

// DeleteKnowledgeCategory 移入回收站(软删除,兼容旧调用)
func DeleteKnowledgeCategory(id string) error { return SoftDeleteKnowledgeCategory(id) }

// RestoreKnowledgeCategory 从回收站恢复(级联子树)
func RestoreKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin restore: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return fmt.Errorf("collect descendants: %w", err)
	}
	allIDs = append([]string{id}, allIDs...)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET deleted_at = NULL WHERE id = ?", cid); err != nil {
			return fmt.Errorf("restore category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET deleted_at = NULL WHERE category_id = ?", cid); err != nil {
			return fmt.Errorf("restore docs of %s: %w", cid, err)
		}
	}
	return tx.Commit()
}

// collectDescendantCategoryIDs 递归收集指定分类下的所有后代分类 ID（不含自身）;
// tx 为 nil 时使用全局 db 连接(只读场景)
func collectDescendantCategoryIDs(tx *sql.Tx, parentID string) ([]string, error) {
	q := func(query string, args ...interface{}) (*sql.Rows, error) {
		if tx != nil {
			return tx.Query(query, args...)
		}
		return db.Query(query, args...)
	}
	rows, err := q("SELECT id FROM knowledge_categories WHERE parent_id = ?", parentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []string
	var subIDs []string
	for rows.Next() {
		var subID string
		if err = rows.Scan(&subID); err != nil {
			return nil, err
		}
		subIDs = append(subIDs, subID)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	for _, subID := range subIDs {
		ids = append(ids, subID)
		grandchildren, err := collectDescendantCategoryIDs(tx, subID)
		if err != nil {
			return nil, err
		}
		ids = append(ids, grandchildren...)
	}
	return ids, nil
}

// ReorderTree 按前端提交的同级分类 id 顺序重写 sort_order(0,1,2...)
func ReorderTree(book, parentID string, ids []string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin reorder: %w", err)
	}
	defer tx.Rollback()
	for i, id := range ids {
		var curBook string
		if err := tx.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", id).Scan(&curBook); err != nil {
			return fmt.Errorf("category %s not found: %w", id, err)
		}
		if curBook != book {
			return fmt.Errorf("cross-book reorder not allowed")
		}
		if _, err := tx.Exec("UPDATE knowledge_categories SET sort_order = ? WHERE id = ?", i, id); err != nil {
			return fmt.Errorf("update order %s: %w", id, err)
		}
	}
	return tx.Commit()
}

// ReorderDocuments 按同级文档 id 顺序重写 sort_order
func ReorderDocuments(categoryID string, ids []string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin doc reorder: %w", err)
	}
	defer tx.Rollback()
	for i, id := range ids {
		var curCat string
		if err := tx.QueryRow("SELECT category_id FROM knowledge_documents WHERE id = ?", id).Scan(&curCat); err != nil {
			return fmt.Errorf("doc %s not found: %w", id, err)
		}
		if curCat != categoryID {
			return fmt.Errorf("doc not in target category")
		}
		if _, err := tx.Exec("UPDATE knowledge_documents SET sort_order = ? WHERE id = ?", i, id); err != nil {
			return fmt.Errorf("update doc order %s: %w", id, err)
		}
	}
	return tx.Commit()
}

// MoveKnowledgeCategory 移动分类到新父级(空=根级);校验同账套、防环、层级上限
func MoveKnowledgeCategory(id string, newParentID *string) error {
	var curBook string
	if err := db.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", id).Scan(&curBook); err != nil {
		return fmt.Errorf("category not found: %w", err)
	}
	var newLevel int
	if newParentID == nil {
		newLevel = 1
	} else {
		var pb string
		var pl int
		if err := db.QueryRow("SELECT book, level FROM knowledge_categories WHERE id = ?", *newParentID).Scan(&pb, &pl); err != nil {
			return fmt.Errorf("parent not found: %w", err)
		}
		if pb != curBook {
			return fmt.Errorf("cross-book move not allowed")
		}
		if *newParentID == id {
			return fmt.Errorf("cannot move to self")
		}
		desc, err := collectDescendantCategoryIDs(nil, id)
		if err != nil {
			return err
		}
		for _, d := range desc {
			if d == *newParentID {
				return fmt.Errorf("cannot move to descendant")
			}
		}
		newLevel = pl + 1
		if newLevel > 3 {
			return fmt.Errorf("max level 3 exceeded")
		}
	}
	var oldLevel int
	if err := db.QueryRow("SELECT level FROM knowledge_categories WHERE id = ?", id).Scan(&oldLevel); err != nil {
		return err
	}
	delta := newLevel - oldLevel
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin move: %w", err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec("UPDATE knowledge_categories SET parent_id = ?, level = ? WHERE id = ?", newParentID, newLevel, id); err != nil {
		return fmt.Errorf("move category: %w", err)
	}
	if delta != 0 {
		// 后代整体调整 level:自身已在上一步 SET 为 newLevel,这里只调整后代
		subIDs, err := collectDescendantCategoryIDs(tx, id)
		if err != nil {
			return fmt.Errorf("collect subtree: %w", err)
		}
		for _, sid := range subIDs {
			if _, err := tx.Exec("UPDATE knowledge_categories SET level = level + ? WHERE id = ?", delta, sid); err != nil {
				return fmt.Errorf("adjust subtree level %s: %w", sid, err)
			}
		}
	}
	return tx.Commit()
}

// ── Knowledge Document CRUD ──

func CreateKnowledgeDocument(categoryID, title string) (*KnowledgeDocument, error) {
	var book string
	if err := db.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", categoryID).Scan(&book); err != nil {
		return nil, fmt.Errorf("category not found: %w", err)
	}
	var nextOrder int
	if err := db.QueryRow("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM knowledge_documents WHERE category_id = ?", categoryID).Scan(&nextOrder); err != nil {
		return nil, fmt.Errorf("next order: %w", err)
	}
	now := time.Now()
	doc := &KnowledgeDocument{
		ID: uuid.New().String(), CategoryID: categoryID, Title: title,
		Content: "", CreatedAt: now, UpdatedAt: now,
		Book: book, SortOrder: nextOrder,
	}
	_, err := db.Exec("INSERT INTO knowledge_documents (id, category_id, title, content, created_at, updated_at, book, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		doc.ID, doc.CategoryID, doc.Title, doc.Content, doc.CreatedAt.Format(time.RFC3339), doc.UpdatedAt.Format(time.RFC3339), book, nextOrder)
	if err != nil {
		return nil, fmt.Errorf("create doc: %w", err)
	}
	return doc, nil
}

func ListKnowledgeDocuments(categoryID string) ([]*KnowledgeDocument, error) {
	rows, err := db.Query("SELECT id, category_id, title, content, created_at, updated_at, book, sort_order, deleted_at, archived_at FROM knowledge_documents WHERE category_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC", categoryID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanKnowledgeDocs(rows)
}

func ListAllKnowledgeDocuments(book string) ([]*KnowledgeDocument, error) {
	if book == "" {
		book = "work"
	}
	// 树形视图只需要元数据，不需要 content（可能很大）。用 '' 占位保持字段结构一致。
	rows, err := db.Query("SELECT id, category_id, title, '' AS content, created_at, updated_at, book, sort_order, deleted_at, archived_at FROM knowledge_documents WHERE book = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC", book)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanKnowledgeDocs(rows)
}

// GetKnowledgeDocument 按 ID 获取单个文档完整内容（含 content 字段）
func GetKnowledgeDocument(id string) (*KnowledgeDocument, error) {
	rows, err := db.Query("SELECT id, category_id, title, content, created_at, updated_at, book, sort_order, deleted_at, archived_at FROM knowledge_documents WHERE id = ?", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	docs, err := scanKnowledgeDocs(rows)
	if err != nil {
		return nil, err
	}
	if len(docs) == 0 {
		return nil, fmt.Errorf("document not found: %s", id)
	}
	return docs[0], nil
}

func UpdateKnowledgeDocument(id string, updates map[string]interface{}) error {
	// 移动到其他分类时校验同账套
	if cid, ok := updates["categoryId"].(string); ok {
		var targetBook, curBook string
		if err := db.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", cid).Scan(&targetBook); err != nil {
			return fmt.Errorf("target category not found: %w", err)
		}
		if err := db.QueryRow("SELECT book FROM knowledge_documents WHERE id = ?", id).Scan(&curBook); err != nil {
			return fmt.Errorf("doc not found: %w", err)
		}
		if targetBook != curBook {
			return fmt.Errorf("cross-book move not allowed")
		}
	}

	// 正文加密落库(空串/未启用加密时原样返回)
	var plainContent string
	if plain, ok := updates["content"].(string); ok {
		plainContent = plain
		enc, err := EncryptContent(plain)
		if err != nil {
			return err
		}
		updates["content"] = enc
	}

	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	now := time.Now().Format(time.RFC3339)
	if _, err = tx.Exec("UPDATE knowledge_documents SET updated_at = ? WHERE id = ?", now, id); err != nil {
		return fmt.Errorf("update updated_at: %w", err)
	}

	for k, v := range updates {
		var q string
		switch k {
		case "title":
			q = "UPDATE knowledge_documents SET title = ? WHERE id = ?"
		case "content":
			q = "UPDATE knowledge_documents SET content = ? WHERE id = ?"
		case "categoryId":
			q = "UPDATE knowledge_documents SET category_id = ? WHERE id = ?"
		default:
			continue
		}
		if _, err = tx.Exec(q, v, id); err != nil {
			return fmt.Errorf("update %s: %w", k, err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit doc: %w", err)
	}
	// 同步检索快照(内容或标题变更)
	if plainContent != "" || updates["title"] != nil {
		_ = syncDocSnapshot(id, plainContent, updates["title"])
	}
	return nil
}

// SoftDeleteKnowledgeDocument 移入回收站;同步清理快捷引用
func SoftDeleteKnowledgeDocument(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	now := time.Now().Format(time.RFC3339)
	if _, err = tx.Exec("UPDATE knowledge_documents SET deleted_at = ?, archived_at = NULL WHERE id = ?", now, id); err != nil {
		return fmt.Errorf("soft delete doc: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", id); err != nil {
		return fmt.Errorf("clean quick access: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit delete doc: %w", err)
	}
	return nil
}

// DeleteKnowledgeDocument 移入回收站(软删除,兼容旧调用)
func DeleteKnowledgeDocument(id string) error { return SoftDeleteKnowledgeDocument(id) }

// RestoreKnowledgeDocument 从回收站恢复单个文档
func RestoreKnowledgeDocument(id string) error {
	_, err := db.Exec("UPDATE knowledge_documents SET deleted_at = NULL WHERE id = ?", id)
	return err
}

// ArchiveKnowledgeCategory 归档分类(级联子树);归档态与回收站互斥,清理快捷引用
func ArchiveKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin archive: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return err
	}
	allIDs = append([]string{id}, allIDs...)
	now := time.Now().Format(time.RFC3339)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET archived_at = ?, deleted_at = NULL WHERE id = ?", now, cid); err != nil {
			return fmt.Errorf("archive category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET archived_at = ?, deleted_at = NULL WHERE category_id = ?", now, cid); err != nil {
			return fmt.Errorf("archive docs of %s: %w", cid, err)
		}
	}
	var docIDs []string
	for _, cid := range allIDs {
		rows, err := tx.Query("SELECT id FROM knowledge_documents WHERE category_id = ?", cid)
		if err != nil {
			return fmt.Errorf("collect docs for %s: %w", cid, err)
		}
		for rows.Next() {
			var did string
			if rows.Scan(&did) == nil {
				docIDs = append(docIDs, did)
			}
		}
		rows.Close()
	}
	for _, did := range docIDs {
		if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", did); err != nil {
			return fmt.Errorf("clean quick access: %w", err)
		}
	}
	return tx.Commit()
}

// UnarchiveKnowledgeCategory 取消归档(级联子树)
func UnarchiveKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin unarchive: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return err
	}
	allIDs = append([]string{id}, allIDs...)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET archived_at = NULL WHERE id = ?", cid); err != nil {
			return fmt.Errorf("unarchive category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET archived_at = NULL WHERE category_id = ?", cid); err != nil {
			return fmt.Errorf("unarchive docs of %s: %w", cid, err)
		}
	}
	return tx.Commit()
}

// ArchiveKnowledgeDocument 归档单个文档(与回收站互斥,清理快捷引用)
func ArchiveKnowledgeDocument(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin archive doc: %w", err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec("UPDATE knowledge_documents SET archived_at = ?, deleted_at = NULL WHERE id = ?", time.Now().Format(time.RFC3339), id); err != nil {
		return fmt.Errorf("archive doc: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", id); err != nil {
		return fmt.Errorf("clean quick access: %w", err)
	}
	return tx.Commit()
}

// UnarchiveKnowledgeDocument 取消归档单个文档
func UnarchiveKnowledgeDocument(id string) error {
	_, err := db.Exec("UPDATE knowledge_documents SET archived_at = NULL WHERE id = ?", id)
	return err
}

// PurgeKnowledgeCategory 彻底删除分类(物理,级联子树,清理 backlinks/快照/快捷引用)
func PurgeKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return fmt.Errorf("collect descendants: %w", err)
	}
	allIDs = append([]string{id}, allIDs...)
	var docIDs []string
	for _, cid := range allIDs {
		// 事务内先收集文档 id,提交后再清理检索快照
		rows, err := tx.Query("SELECT id FROM knowledge_documents WHERE category_id = ?", cid)
		if err != nil {
			return fmt.Errorf("collect docs for %s: %w", cid, err)
		}
		for rows.Next() {
			var did string
			if rows.Scan(&did) == nil {
				docIDs = append(docIDs, did)
			}
		}
		rows.Close()
		if _, err = tx.Exec("DELETE FROM backlinks WHERE source_doc_id IN (SELECT id FROM knowledge_documents WHERE category_id = ?) OR target_doc_id IN (SELECT id FROM knowledge_documents WHERE category_id = ?)", cid, cid); err != nil {
			return fmt.Errorf("delete backlinks for %s: %w", cid, err)
		}
		if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id IN (SELECT id FROM knowledge_documents WHERE category_id = ?)", cid); err != nil {
			return fmt.Errorf("delete quick access for %s: %w", cid, err)
		}
		if _, err = tx.Exec("DELETE FROM knowledge_documents WHERE category_id = ?", cid); err != nil {
			return fmt.Errorf("delete docs for %s: %w", cid, err)
		}
		if _, err = tx.Exec("DELETE FROM knowledge_categories WHERE id = ?", cid); err != nil {
			return fmt.Errorf("delete category %s: %w", cid, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit purge: %w", err)
	}
	for _, did := range docIDs {
		_ = DeleteSnapshot("knowledge", did)
	}
	return nil
}

// PurgeKnowledgeDocument 彻底删除单个文档
func PurgeKnowledgeDocument(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec("DELETE FROM backlinks WHERE source_doc_id = ? OR target_doc_id = ?", id, id); err != nil {
		return fmt.Errorf("delete backlinks: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", id); err != nil {
		return fmt.Errorf("delete quick access: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM knowledge_documents WHERE id = ?", id); err != nil {
		return fmt.Errorf("delete doc: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit purge doc: %w", err)
	}
	_ = DeleteSnapshot("knowledge", id)
	return nil
}

// EmptyTrash 清空指定账套回收站(物理删除全部软删节点)
func EmptyTrash(book string) error {
	rows, err := db.Query("SELECT id, 'category' FROM knowledge_categories WHERE book = ? AND deleted_at IS NOT NULL UNION ALL SELECT id, 'doc' FROM knowledge_documents WHERE book = ? AND deleted_at IS NOT NULL", book, book)
	if err != nil {
		return fmt.Errorf("list trash ids: %w", err)
	}
	defer rows.Close()
	var ids []string
	var kinds []string
	for rows.Next() {
		var id, kind string
		if err := rows.Scan(&id, &kind); err != nil {
			return err
		}
		ids = append(ids, id)
		kinds = append(kinds, kind)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i, id := range ids {
		if kinds[i] == "category" {
			if err := PurgeKnowledgeCategory(id); err != nil {
				return err
			}
		} else {
			if err := PurgeKnowledgeDocument(id); err != nil {
				return err
			}
		}
	}
	return nil
}

// ListTrashItems 回收站分页列表(分类+文档混排,名称模糊搜索)
func ListTrashItems(book string, page, pageSize int, keyword string) (*PagedItems, error) {
	return listBinItems(book, page, pageSize, keyword, true)
}

// ListArchiveItems 已归档分页列表
func ListArchiveItems(book string, page, pageSize int, keyword string) (*PagedItems, error) {
	return listBinItems(book, page, pageSize, keyword, false)
}

func listBinItems(book string, page, pageSize int, keyword string, trash bool) (*PagedItems, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	stateCol := "archived_at"
	if trash {
		stateCol = "deleted_at"
	}
	catWhere := "book = ? AND " + stateCol + " IS NOT NULL"
	docWhere := "book = ? AND " + stateCol + " IS NOT NULL"
	args := []interface{}{book}
	if keyword != "" {
		catWhere += " AND name LIKE ?"
		docWhere += " AND title LIKE ?"
		args = append(args, "%"+keyword+"%")
	}

	countArgs := append([]interface{}{}, args...)
	countSQL := "SELECT (SELECT COUNT(*) FROM knowledge_categories WHERE " + catWhere + ") + (SELECT COUNT(*) FROM knowledge_documents WHERE " + docWhere + ")"
	var total int
	if err := db.QueryRow(countSQL, append(countArgs, countArgs...)...).Scan(&total); err != nil {
		return nil, fmt.Errorf("count items: %w", err)
	}

	listSQL := `
		SELECT id, 'category' AS type, name, parent_id, '' AS category_id, book, COALESCE(deleted_at,'') AS deleted_at, archived_at
		FROM knowledge_categories WHERE ` + catWhere + `
		UNION ALL
		SELECT id, 'doc' AS type, title, NULL, category_id, book, COALESCE(deleted_at,'') AS deleted_at, archived_at
		FROM knowledge_documents WHERE ` + docWhere + `
		ORDER BY deleted_at DESC
		LIMIT ? OFFSET ?`
	listArgs := append([]interface{}{}, args...)
	listArgs = append(listArgs, args...)
	listArgs = append(listArgs, pageSize, (page-1)*pageSize)
	rows, err := db.Query(listSQL, listArgs...)
	if err != nil {
		return nil, fmt.Errorf("list items: %w", err)
	}
	defer rows.Close()
	items := make([]*TrashItem, 0)
	for rows.Next() {
		it := &TrashItem{}
		var pid, cid *string
		var arc *string
		if err := rows.Scan(&it.ID, &it.Type, &it.Name, &pid, &cid, &it.Book, &it.DeletedAt, &arc); err != nil {
			return nil, err
		}
		it.ParentID, it.CategoryID, it.ArchivedAt = pid, stringFromPtr(cid), arc
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &PagedItems{Items: items, Total: total, Page: page, PageSize: pageSize}, nil
}

func stringFromPtr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// GetKnowledgeSummary 回收站/归档数量(底部徽标)
func GetKnowledgeSummary(book string) (*KnowledgeSummary, error) {
	s := &KnowledgeSummary{}
	var cats, docs int
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE book = ? AND deleted_at IS NOT NULL", book).Scan(&cats); err != nil {
		return nil, err
	}
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_documents WHERE book = ? AND deleted_at IS NOT NULL", book).Scan(&docs); err != nil {
		return nil, err
	}
	s.TrashCount = cats + docs
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE book = ? AND archived_at IS NOT NULL", book).Scan(&cats); err != nil {
		return nil, err
	}
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_documents WHERE book = ? AND archived_at IS NOT NULL", book).Scan(&docs); err != nil {
		return nil, err
	}
	s.ArchiveCount = cats + docs
	return s, nil
}

// AddQuickAccess 添加快捷访问(仅正常状态文档,同账套,幂等)
func AddQuickAccess(book, docID string) error {
	var dBook, dTitle string
	var del, arc *string
	if err := db.QueryRow("SELECT book, title, deleted_at, archived_at FROM knowledge_documents WHERE id = ?", docID).Scan(&dBook, &dTitle, &del, &arc); err != nil {
		return fmt.Errorf("doc not found: %w", err)
	}
	if dBook != book {
		return fmt.Errorf("cross-book quick access not allowed")
	}
	if del != nil || arc != nil {
		return fmt.Errorf("doc is in trash or archive")
	}
	_, err := db.Exec(
		`INSERT INTO knowledge_quick_access (id, book, doc_id, sort_order, created_at)
		 VALUES (?, ?, ?, COALESCE((SELECT MAX(sort_order) FROM knowledge_quick_access WHERE book = ?), -1) + 1, ?)
		 ON CONFLICT(book, doc_id) DO NOTHING`,
		uuid.New().String(), book, docID, book, time.Now().Format(time.RFC3339))
	return err
}

// RemoveQuickAccess 移除快捷访问
func RemoveQuickAccess(book, docID string) error {
	_, err := db.Exec("DELETE FROM knowledge_quick_access WHERE book = ? AND doc_id = ?", book, docID)
	return err
}

// ListQuickAccess 快捷访问列表(含文档标题,按添加顺序)
func ListQuickAccess(book string) ([]*QuickAccess, error) {
	rows, err := db.Query(`
		SELECT qa.id, qa.book, qa.doc_id, d.title, qa.sort_order
		FROM knowledge_quick_access qa
		JOIN knowledge_documents d ON d.id = qa.doc_id
		WHERE qa.book = ? AND d.deleted_at IS NULL AND d.archived_at IS NULL
		ORDER BY qa.sort_order ASC, qa.created_at ASC`, book)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]*QuickAccess, 0)
	for rows.Next() {
		q := &QuickAccess{}
		if err := rows.Scan(&q.ID, &q.Book, &q.DocID, &q.DocTitle, &q.SortOrder); err != nil {
			return nil, err
		}
		list = append(list, q)
	}
	return list, rows.Err()
}

// IsKnowledgeCategory 判断 id 是否为分类节点
func IsKnowledgeCategory(id string) bool {
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE id = ?", id).Scan(&n); err != nil {
		return false
	}
	return n > 0
}

func scanKnowledgeDocs(rows *sql.Rows) ([]*KnowledgeDocument, error) {
	list := make([]*KnowledgeDocument, 0)
	for rows.Next() {
		d := &KnowledgeDocument{}
		var ca, ua string
		var del, arc *string
		if err := rows.Scan(&d.ID, &d.CategoryID, &d.Title, &d.Content, &ca, &ua, &d.Book, &d.SortOrder, &del, &arc); err != nil {
			return nil, err
		}
		if plain, err := DecryptContent(d.Content); err == nil {
			d.Content = plain
		}
		d.CreatedAt, _ = time.Parse(time.RFC3339, ca)
		d.UpdatedAt, _ = time.Parse(time.RFC3339, ua)
		d.DeletedAt, d.ArchivedAt = del, arc
		list = append(list, d)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("rows iteration: %w", err)
	}
	return list, nil
}

// ── Backlink ──

func AddBacklink(sourceID, targetID, context string) error {
	_, err := db.Exec("INSERT OR IGNORE INTO backlinks (source_doc_id, target_doc_id, context) VALUES (?, ?, ?)", sourceID, targetID, context)
	return err
}

func ListBacklinks(targetDocID string) ([]Backlink, error) {
	rows, err := db.Query("SELECT b.source_doc_id, b.target_doc_id, b.context, COALESCE(d.title, '') FROM backlinks b LEFT JOIN knowledge_documents d ON b.source_doc_id = d.id WHERE b.target_doc_id = ?", targetDocID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]Backlink, 0)
	for rows.Next() {
		b := Backlink{}
		if err := rows.Scan(&b.SourceDocID, &b.TargetDocID, &b.Context, &b.SourceTitle); err != nil {
			return nil, err
		}
		list = append(list, b)
	}
	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("rows iteration: %w", err)
	}
	return list, nil
}

// --- Settings（通用键值设置，供各模块的配置项持久化） ---

// GetSetting 读取设置；不存在时返回空字符串（不报错）。
func GetSetting(key string) (string, error) {
	var value string
	err := db.QueryRow("SELECT value FROM settings WHERE key = ?", key).Scan(&value)
	if err == sql.ErrNoRows {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("get setting %q: %w", key, err)
	}
	return value, nil
}

// SetSetting 写入或更新设置（upsert）。
func SetSetting(key, value string) error {
	_, err := db.Exec(
		`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
		key, value, time.Now().Format(time.RFC3339),
	)
	if err != nil {
		return fmt.Errorf("set setting %q: %w", key, err)
	}
	return nil
}

// BackupDatabase 将当前 db 与 wal 复制到 data/backups/zhixu-<ts>/。
func BackupDatabase() (string, int64, error) {
	dataDir := GetDataDir()
	ts := time.Now().Format("20060102-150405")
	dest := filepath.Join(dataDir, "backups", "zhixu-"+ts)
	if err := os.MkdirAll(dest, 0755); err != nil {
		return "", 0, err
	}
	var total int64
	for _, name := range []string{"zhixu.db", "zhixu.db-wal", "zhixu.db-shm"} {
		src := filepath.Join(dataDir, name)
		if _, err := os.Stat(src); err != nil {
			continue
		}
		in, err := os.Open(src)
		if err != nil {
			return "", 0, err
		}
		out, err := os.Create(filepath.Join(dest, name))
		if err != nil {
			in.Close()
			return "", 0, err
		}
		n, err := io.Copy(out, in)
		in.Close()
		out.Close()
		if err != nil {
			return "", 0, err
		}
		total += n
	}
	return dest, total, nil
}
