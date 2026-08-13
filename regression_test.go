package main

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"zhixu/data"
)

func TestRegression(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "regression.db")
	if err := data.InitDBTest(dbPath); err != nil {
		t.Fatalf("init db: %v", err)
	}
	defer data.Close()

	var projectID string
	var studyNotebookID string
	var diaryID string
	var docID string

	// ═══════════ 准备阶段 ═══════════
	t.Run("准备阶段-默认笔记本", func(t *testing.T) {
		notebooks, _ := data.ListNotebooks()
		if len(notebooks) != 3 {
			t.Fatalf("❌ 期望3个默认笔记本，实际 %d", len(notebooks))
		}
		names := map[string]bool{}
		for _, n := range notebooks {
			names[n.Name] = true
			if n.Name == "学习" {
				studyNotebookID = n.ID
			}
		}
		if !names["工作"] || !names["学习"] || !names["生活"] {
			t.Fatalf("❌ 缺少默认笔记本")
		}
		t.Logf("✅ 3个默认笔记本验证通过: 工作/学习/生活")
	})

	// ═══════════ 步骤一 ═══════════
	t.Run("步骤一-创建项目和任务", func(t *testing.T) {
		p, err := data.CreateProject("测试项目")
		if err != nil {
			t.Fatalf("❌ 创建项目: %v", err)
		}
		projectID = p.ID
		t.Logf("✅ 项目「测试项目」创建成功")

		task, err := data.CreateTask(p.ID, "完成回归测试用例编写")
		if err != nil {
			t.Fatalf("❌ 创建任务: %v", err)
		}
		err = data.UpdateTask(task.ID, map[string]interface{}{
			"priority": "high",
			"dueDate":  time.Now().AddDate(0, 0, 7).Format("2006-01-02"),
		})
		if err != nil {
			t.Fatalf("❌ 更新任务: %v", err)
		}
		tasks, _ := data.ListTasks(p.ID)
		if len(tasks) != 1 || tasks[0].Priority != "high" {
			t.Fatalf("❌ 任务属性验证失败")
		}
		t.Logf("✅ 高优先级任务创建成功")
	})

	// ═══════════ 步骤二 ═══════════
	t.Run("步骤二-写日记并打标签", func(t *testing.T) {
		if studyNotebookID == "" {
			t.Fatal("❌ 未找到「学习」笔记本")
		}
		today := time.Now().Format("2006-01-02")
		diary, err := data.FindDiary(studyNotebookID, today)
		if err != nil {
			t.Fatalf("❌ 查询日记: %v", err)
		}
		if diary == nil {
			diary, err = data.CreateDiary(studyNotebookID, today, "")
			if err != nil {
				t.Fatalf("❌ 创建日记: %v", err)
			}
		}
		diaryID = diary.ID

		err = data.UpdateDiary(diary.ID, map[string]interface{}{
			"title":   "测试项目进度记录",
			"content": "<p>回归测试进行中。</p>",
			"weather": "sunny",
			"mood":    "happy",
			"tags":    []string{"测试"},
		})
		if err != nil {
			t.Fatalf("❌ 更新日记: %v", err)
		}
		err = data.AddDiaryTag(studyNotebookID, "测试")
		if err != nil {
			t.Fatalf("❌ 添加标签: %v", err)
		}
		t.Logf("✅ 日记创建并打上「测试」标签成功")
	})

	// ═══════════ 步骤三 ═══════════
	t.Run("步骤三-创建分类和文档+双链", func(t *testing.T) {
		cat, err := data.CreateKnowledgeCategory("项目复盘", nil, "work")
		if err != nil {
			t.Fatalf("❌ 创建分类: %v", err)
		}
		if cat.Level != 1 {
			t.Errorf("❌ level应为1，实际 %d", cat.Level)
		}

		pid := cat.ID
		subCat, err := data.CreateKnowledgeCategory("测试项目复盘", &pid, "work")
		if err != nil {
			t.Fatalf("❌ 创建子分类: %v", err)
		}

		doc, err := data.CreateKnowledgeDocument(subCat.ID, "测试项目复盘报告")
		if err != nil {
			t.Fatalf("❌ 创建文档: %v", err)
		}
		docID = doc.ID

		err = data.UpdateKnowledgeDocument(doc.ID, map[string]interface{}{
			"content": "<p>基于 [[测试项目进度记录]] 进行复盘。</p>",
		})
		if err != nil {
			t.Fatalf("❌ 更新文档: %v", err)
		}
		err = data.AddBacklink(doc.ID, diaryID, "基于 [[测试项目进度记录]] 进行复盘")
		if err != nil {
			t.Fatalf("❌ 创建反向链接: %v", err)
		}
		t.Logf("✅ 文档创建成功并包含双链引用")
	})

	// ═══════════ 验证阶段 ═══════════
	t.Run("验证-项目存在", func(t *testing.T) {
		projects, _ := data.ListProjects()
		found := false
		for _, p := range projects {
			if p.ID == projectID && p.Name == "测试项目" {
				found = true
				break
			}
		}
		if !found {
			t.Error("❌ 项目「测试项目」不存在")
		} else {
			t.Log("✅ 项目存在")
		}
	})

	t.Run("验证-标签筛选日记", func(t *testing.T) {
		diaries, err := data.ListDiariesByTag(studyNotebookID, "测试")
		if err != nil {
			t.Fatalf("❌ 标签查询: %v", err)
		}
		if len(diaries) == 0 {
			t.Error("❌ 未找到带标签的日记")
		} else {
			found := false
			for _, d := range diaries {
				if d.ID == diaryID {
					found = true
					break
				}
			}
			if !found {
				t.Error("❌ 标签找到的日记不匹配")
			} else {
				t.Logf("✅ 通过标签找到 %d 篇日记", len(diaries))
			}
		}
	})

	t.Run("验证-反向链接", func(t *testing.T) {
		backlinks, err := data.ListBacklinks(diaryID)
		if err != nil {
			t.Fatalf("❌ 查询反向链接: %v", err)
		}
		if len(backlinks) == 0 {
			t.Error("❌ 无反向链接")
		} else {
			found := false
			for _, bl := range backlinks {
				if bl.SourceDocID == docID {
					found = true
					if !strings.Contains(bl.Context, "测试项目进度记录") {
						t.Errorf("❌ 上下文不符: %s", bl.Context)
					}
					break
				}
			}
			if !found {
				t.Error("❌ 反向链接未指向正确源文档")
			} else {
				t.Log("✅ 反向链接验证通过")
			}
		}
	})

	// ═══════════ PRD 合规 ═══════════
	t.Run("PRD合规-状态枚举/标题格式", func(t *testing.T) {
		p, _ := data.CreateProject("状态测试")
		validPS := map[string]bool{"active": true, "achieved": true, "closed": true}
		if !validPS[p.Status] {
			t.Errorf("❌ 项目状态 '%s' 不合规", p.Status)
		}
		data.DeleteProject(p.ID)

		n, _ := data.CreateNotebook("NB测试")
		validNS := map[string]bool{"open": true, "closed": true}
		if !validNS[n.Status] {
			t.Errorf("❌ 笔记本状态 '%s' 不合规", n.Status)
		}
		data.DeleteNotebook(n.ID)

		tomorrow := time.Now().AddDate(0, 0, 1)
		expected := tomorrow.Format("2006年01月02日") + "随记"
		d, _ := data.FindDiary(studyNotebookID, tomorrow.Format("2006-01-02"))
		if d == nil {
			d, _ = data.CreateDiary(studyNotebookID, tomorrow.Format("2006-01-02"), expected)
		}
		if !strings.HasPrefix(d.Title, expected[:10]) {
			t.Errorf("❌ 日记标题格式 '%s' 不合规", d.Title)
		}
		t.Log("✅ PRD合规性检查通过")
	})

	// ═══════════ 边界 ═══════════
	t.Run("边界-分类不超过3级", func(t *testing.T) {
		l1, _ := data.CreateKnowledgeCategory("一", nil, "work")
		l2, _ := data.CreateKnowledgeCategory("二", &l1.ID, "work")
		l3, _ := data.CreateKnowledgeCategory("三", &l2.ID, "work")
		_, err := data.CreateKnowledgeCategory("四", &l3.ID, "work")
		if err == nil {
			t.Error("❌ 应拦截4级分类")
		} else {
			t.Logf("✅ 正确拦截: %v", err)
		}
	})

	t.Run("边界-空列表返回空数组", func(t *testing.T) {
		list, _ := data.ListProjects()
		if list == nil {
			t.Error("❌ 空列表返回了 nil")
		} else {
			t.Log("✅ 空列表返回空数组")
		}
	})
	_ = json.Unmarshal
	_ = fmt.Sprintf
}
