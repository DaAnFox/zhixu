package main

import (
	"path/filepath"
	"testing"
	"time"
	"zhixu/data"
)

func TestDataLayer(t *testing.T) {
	// Init test database (file-based to avoid modernc in-memory isolation)
	dbPath := filepath.Join(t.TempDir(), "test.db")
	if err := data.InitDBTest(dbPath); err != nil {
		t.Fatalf("init test db: %v", err)
	}
	defer data.Close()

	// ── Project CRUD ──
	t.Run("CreateProject", func(t *testing.T) {
		p, err := data.CreateProject("测试项目")
		if err != nil {
			t.Fatalf("create project: %v", err)
		}
		if p.Name != "测试项目" {
			t.Errorf("expected name '测试项目', got '%s'", p.Name)
		}
		if p.Status != "active" {
			t.Errorf("expected status 'active', got '%s'", p.Status)
		}
		if p.ID == "" {
			t.Error("expected non-empty ID")
		}
	})

	t.Run("ListProjects", func(t *testing.T) {
		projects, err := data.ListProjects()
		if err != nil {
			t.Fatalf("list projects: %v", err)
		}
		if len(projects) < 1 {
			t.Fatal("expected at least 1 project")
		}
	})

	t.Run("UpdateProjectStatus", func(t *testing.T) {
		projects, _ := data.ListProjects()
		if len(projects) == 0 {
			t.Fatal("no projects to update")
		}
		err := data.UpdateProjectStatus(projects[0].ID, "achieved")
		if err != nil {
			t.Fatalf("update status: %v", err)
		}
		// Reload and verify
		updated, _ := data.ListProjects()
		for _, p := range updated {
			if p.ID == projects[0].ID && p.Status != "achieved" {
				t.Errorf("expected status 'achieved', got '%s'", p.Status)
			}
		}
	})

	t.Run("RenameProject", func(t *testing.T) {
		projects, _ := data.ListProjects()
		err := data.RenameProject(projects[0].ID, "改名项目")
		if err != nil {
			t.Fatalf("rename project: %v", err)
		}
	})

	// ── Task CRUD ──
	var projectID string
	t.Run("CreateTask", func(t *testing.T) {
		projects, _ := data.ListProjects()
		projectID = projects[0].ID

		task, err := data.CreateTask(projectID, "测试任务")
		if err != nil {
			t.Fatalf("create task: %v", err)
		}
		if task.Name != "测试任务" {
			t.Errorf("expected '测试任务', got '%s'", task.Name)
		}
		if task.Priority != "medium" {
			t.Errorf("expected priority 'medium', got '%s'", task.Priority)
		}
		if task.Status != "todo" {
			t.Errorf("expected status 'todo', got '%s'", task.Status)
		}
	})

	t.Run("ListTasks", func(t *testing.T) {
		tasks, err := data.ListTasks(projectID)
		if err != nil {
			t.Fatalf("list tasks: %v", err)
		}
		if len(tasks) < 1 {
			t.Fatal("expected at least 1 task")
		}
		if tasks[0].FollowUps == nil {
			t.Error("expected non-nil FollowUps")
		}
	})

	t.Run("UpdateTask", func(t *testing.T) {
		tasks, _ := data.ListTasks(projectID)
		if len(tasks) == 0 {
			t.Fatal("no tasks to update")
		}
		err := data.UpdateTask(tasks[0].ID, map[string]interface{}{
			"name":     "更新后的任务",
			"priority": "high",
			"status":   "in_progress",
		})
		if err != nil {
			t.Fatalf("update task: %v", err)
		}
		// Verify through fresh query
		updated, _ := data.ListTasks(projectID)
		for _, task := range updated {
			if task.ID == tasks[0].ID {
				if task.Name != "更新后的任务" {
					t.Errorf("name mismatch: '%s'", task.Name)
				}
				if task.Priority != "high" {
					t.Errorf("priority mismatch: '%s'", task.Priority)
				}
				if task.Status != "in_progress" {
					t.Errorf("status mismatch: '%s'", task.Status)
				}
			}
		}
	})

	t.Run("UpdateTaskAssigneeAndStatus", func(t *testing.T) {
		tasks, _ := data.ListTasks(projectID)
		if len(tasks) == 0 {
			t.Fatal("no tasks to update")
		}
		id := tasks[0].ID
		// 负责人字段
		assignee := "张三"
		if err := data.UpdateTask(id, map[string]interface{}{"assignee": assignee}); err != nil {
			t.Fatalf("update assignee: %v", err)
		}
		// 扩展状态：暂停 / 放弃
		if err := data.UpdateTask(id, map[string]interface{}{"status": "paused"}); err != nil {
			t.Fatalf("update status paused: %v", err)
		}
		updated, _ := data.ListTasks(projectID)
		for _, task := range updated {
			if task.ID == id {
				if task.Assignee == nil || *task.Assignee != assignee {
					t.Errorf("assignee mismatch: %v", task.Assignee)
				}
				if task.Status != "paused" {
					t.Errorf("status mismatch: '%s'", task.Status)
				}
			}
		}
		// 放弃状态 + 清空负责人
		if err := data.UpdateTask(id, map[string]interface{}{"status": "abandoned", "assignee": nil}); err != nil {
			t.Fatalf("update status abandoned: %v", err)
		}
		updated, _ = data.ListTasks(projectID)
		for _, task := range updated {
			if task.ID == id && task.Status != "abandoned" {
				t.Errorf("status mismatch: '%s'", task.Status)
			}
		}
	})

	// ── FollowUp CRUD ──
	t.Run("AddFollowUp", func(t *testing.T) {
		tasks, _ := data.ListTasks(projectID)
		if len(tasks) == 0 {
			t.Fatal("no tasks for follow-up")
		}
		f, err := data.AddFollowUp(tasks[0].ID, "2026-07-23", "测试跟进内容")
		if err != nil {
			t.Fatalf("add follow-up: %v", err)
		}
		if f.Text != "测试跟进内容" {
			t.Errorf("expected '测试跟进内容', got '%s'", f.Text)
		}
		if f.Date != "2026-07-23" {
			t.Errorf("expected date '2026-07-23', got '%s'", f.Date)
		}

		// Verify follow-up appears in task
		updated, _ := data.ListTasks(projectID)
		for _, task := range updated {
			if task.ID == tasks[0].ID {
				if len(task.FollowUps) != 1 {
					t.Errorf("expected 1 follow-up, got %d", len(task.FollowUps))
				}
			}
		}
	})

	t.Run("DeleteTask", func(t *testing.T) {
		tasks, _ := data.ListTasks(projectID)
		if len(tasks) == 0 {
			t.Fatal("no tasks to delete")
		}
		err := data.DeleteTask(tasks[0].ID)
		if err != nil {
			t.Fatalf("delete task: %v", err)
		}
		remaining, _ := data.ListTasks(projectID)
		for _, task := range remaining {
			if task.ID == tasks[0].ID {
				t.Errorf("task still exists after delete")
			}
		}
	})

	t.Run("DeleteProject", func(t *testing.T) {
		projects, _ := data.ListProjects()
		err := data.DeleteProject(projects[0].ID)
		if err != nil {
			t.Fatalf("delete project: %v", err)
		}
	})

	// ── Diary 判空与更新规则 ──
	t.Run("IsDiaryContentEmpty", func(t *testing.T) {
		cases := []struct {
			name    string
			content string
			want    bool
		}{
			{"空字符串", "", true},
			{"纯空白", "   \t\n", true},
			{"纯HTML标签无文本", "<p></p><br/>", true},
			{"仅nbsp实体", "<p>&nbsp;&ensp;</p>", true},
			{"有文本", "<p>hello</p>", false},
			{"有中文", "<p>你好世界</p>", false},
			{"混合实体与文本", "<p>&nbsp;a&nbsp;</p>", false},
		}
		for _, c := range cases {
			got := data.IsDiaryContentEmpty(c.content)
			if got != c.want {
				t.Errorf("%s: IsDiaryContentEmpty(%q) = %v, want %v", c.name, c.content, got, c.want)
			}
		}
	})

	t.Run("UpdateDiary_空内容删除日记", func(t *testing.T) {
		nb, _ := data.ListNotebooks()
		d, err := data.CreateDiary(nb[0].ID, "2026-01-01", "测试标题")
		if err != nil {
			t.Fatalf("create diary: %v", err)
		}
		// 先填内容，再清空 → 应被删除
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"content": "<p>有内容</p>"}); err != nil {
			t.Fatalf("update with content: %v", err)
		}
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"content": "<p></p>"}); err != nil {
			t.Fatalf("update empty content: %v", err)
		}
		if got, _ := data.FindDiary(nb[0].ID, "2026-01-01"); got != nil {
			t.Errorf("空内容日记应被删除，但仍存在: %+v", got)
		}
	})

	t.Run("UpdateDiary_今天清空内容保留日记", func(t *testing.T) {
		nb, _ := data.ListNotebooks()
		today := time.Now().Format("2006-01-02")
		d, err := data.CreateDiary(nb[0].ID, today, "今天标题")
		if err != nil {
			t.Fatalf("create diary: %v", err)
		}
		// 先填内容，再清空 → 今天应保留（今天的空日志要显示在树上）
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"content": "<p>有内容</p>"}); err != nil {
			t.Fatalf("update with content: %v", err)
		}
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"content": "<p></p>"}); err != nil {
			t.Fatalf("update empty content: %v", err)
		}
		if got, _ := data.FindDiary(nb[0].ID, today); got == nil {
			t.Error("今天的空日记应保留，但已被删除")
		}
		if d2, _ := data.FindDiary(nb[0].ID, today); d2 != nil {
			data.DeleteDiary(d2.ID)
		}
	})

	t.Run("UpdateDiary_标题更新不触发删除", func(t *testing.T) {
		nb, _ := data.ListNotebooks()
		d, err := data.CreateDiary(nb[0].ID, "2026-01-02", "原标题")
		if err != nil {
			t.Fatalf("create diary: %v", err)
		}
		// 仅更新标题（updates 里没有 content key）→ 不应被删除
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"title": "新标题"}); err != nil {
			t.Fatalf("update title: %v", err)
		}
		got, _ := data.FindDiary(nb[0].ID, "2026-01-02")
		if got == nil {
			t.Fatal("仅更新标题不应删除日记")
		}
		if got.Title != "新标题" {
			t.Errorf("标题应为'新标题', got %q", got.Title)
		}
		data.DeleteDiary(d.ID)
	})

	t.Run("CleanEmptyDiaries_仅清理历史空日记", func(t *testing.T) {
		nb, _ := data.ListNotebooks()
		nbID := nb[0].ID
		today := "2026-08-06"

		// 历史空日记（应清理）
		data.CreateDiary(nbID, "2026-07-01", "2026年7月1日 周三")
		// 历史非空日记（应保留）
		oldFull, _ := data.CreateDiary(nbID, "2026-07-15", "2026年7月15日 周二")
		_ = data.UpdateDiary(oldFull.ID, map[string]interface{}{"content": "<p>有内容</p>"})
		// 今天空日记（应保留——用户可能正在写）
		todayEmpty, _ := data.CreateDiary(nbID, today, "今天标题")

		deleted, err := data.CleanEmptyDiaries(nbID, today)
		if err != nil {
			t.Fatalf("clean empty diaries: %v", err)
		}
		if deleted != 1 {
			t.Errorf("期望清理 1 篇，实际 %d", deleted)
		}
		if got, _ := data.FindDiary(nbID, "2026-07-01"); got != nil {
			t.Error("历史空日记应被清理")
		}
		if got, _ := data.FindDiary(nbID, "2026-07-15"); got == nil {
			t.Error("历史非空日记应保留")
		}
		if got, _ := data.FindDiary(nbID, today); got == nil {
			t.Error("今天空日记应保留")
		}
		// 清理测试残留
		data.DeleteDiary(oldFull.ID)
		data.DeleteDiary(todayEmpty.ID)
	})

	t.Run("CleanAllEmptyDiaries_遍历所有笔记本", func(t *testing.T) {
		nbs, _ := data.ListNotebooks()
		today := "2026-08-06"
		// 在前两个笔记本各建一条历史空日记
		var created []string
		for _, nb := range nbs[:2] {
			d, _ := data.CreateDiary(nb.ID, "2026-06-01", "历史空")
			created = append(created, d.ID)
		}
		err := data.CleanAllEmptyDiaries(today)
		if err != nil {
			t.Fatalf("clean all: %v", err)
		}
		for _, id := range created {
			for _, nb := range nbs[:2] {
				list, _ := data.ListDiariesByNotebook(nb.ID)
				for _, d := range list {
					if d.ID == id {
						t.Errorf("日记 %s 应被清理但仍存在", id)
					}
				}
			}
		}
	})
}
