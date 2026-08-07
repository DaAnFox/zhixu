package main

import (
	"database/sql"
	"fmt"
	"os"

	_ "modernc.org/sqlite"
)

func main() {
	dbPath := `d:\Code\MyTest\GoDemo\build\bin\data\zhixu.db`
	if len(os.Args) > 1 {
		dbPath = os.Args[1]
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		fmt.Println("打开数据库失败:", err)
		os.Exit(1)
	}
	defer db.Close()

	// 1. knowledge_categories 表
	fmt.Println("=== knowledge_categories ===")
	rows, err := db.Query("SELECT id, name, parent_id, level, sort_order FROM knowledge_categories ORDER BY level, sort_order")
	if err != nil {
		fmt.Println("查询失败:", err)
	} else {
		for rows.Next() {
			var id, name string
			var parentID sql.NullString
			var level, sortOrder int
			rows.Scan(&id, &name, &parentID, &level, &sortOrder)
			fmt.Printf("  id=%s name=%s parent=%v level=%d sort=%d\n", id, name, parentID.String, level, sortOrder)
		}
		rows.Close()
	}

	// 2. knowledge_documents 表
	fmt.Println("\n=== knowledge_documents ===")
	rows, err = db.Query("SELECT id, category_id, title, length(content), created_at, updated_at FROM knowledge_documents ORDER BY updated_at DESC")
	if err != nil {
		fmt.Println("查询失败:", err)
	} else {
		count := 0
		for rows.Next() {
			var id, catID, title, createdAt, updatedAt string
			var contentLen int
			rows.Scan(&id, &catID, &title, &contentLen, &createdAt, &updatedAt)
			fmt.Printf("  id=%s cat=%s title=%q contentLen=%d created=%s updated=%s\n", id, catID, title, contentLen, createdAt, updatedAt)
			count++
		}
		rows.Close()
		fmt.Printf("  共 %d 条文档记录\n", count)
	}

	// 3. backlinks 表
	fmt.Println("\n=== backlinks ===")
	rows, err = db.Query("SELECT source_doc_id, target_doc_id, context FROM backlinks")
	if err != nil {
		fmt.Println("查询失败:", err)
	} else {
		count := 0
		for rows.Next() {
			var source, target, context string
			rows.Scan(&source, &target, &context)
			fmt.Printf("  source=%s target=%s context=%q\n", source, target, context)
			count++
		}
		rows.Close()
		fmt.Printf("  共 %d 条反向链接记录\n", count)
	}

	// 4. 检查是否有孤立的文档（category_id 不存在于 categories 表）
	fmt.Println("\n=== 孤立文档检查（category_id 不存在）===")
	rows, err = db.Query(`SELECT d.id, d.category_id, d.title FROM knowledge_documents d
		LEFT JOIN knowledge_categories c ON d.category_id = c.id
		WHERE c.id IS NULL`)
	if err != nil {
		fmt.Println("查询失败:", err)
	} else {
		count := 0
		for rows.Next() {
			var id, catID, title string
			rows.Scan(&id, &catID, &title)
			fmt.Printf("  孤立文档: id=%s cat=%s title=%q\n", id, catID, title)
			count++
		}
		rows.Close()
		fmt.Printf("  共 %d 条孤立文档\n", count)
	}

	// 5. 检查 documents 表是否有 content 不为空但用户说已删除全部
	fmt.Println("\n=== content 非空的文档 ===")
	rows, err = db.Query("SELECT id, title, length(content) FROM knowledge_documents WHERE length(content) > 0")
	if err != nil {
		fmt.Println("查询失败:", err)
	} else {
		count := 0
		for rows.Next() {
			var id, title string
			var contentLen int
			rows.Scan(&id, &title, &contentLen)
			fmt.Printf("  id=%s title=%q contentLen=%d\n", id, title, contentLen)
			count++
		}
		rows.Close()
		fmt.Printf("  共 %d 条有内容的文档\n", count)
	}

	// 6. 日志表（顺便看下）
	fmt.Println("\n=== diaries（日志表，顺便检查）===")
	rows, err = db.Query("SELECT id, notebook_id, date, title, length(content) FROM diaries ORDER BY date DESC LIMIT 10")
	if err != nil {
		fmt.Println("查询失败:", err)
	} else {
		for rows.Next() {
			var id, nbID, date, title string
			var contentLen int
			rows.Scan(&id, &nbID, &date, &title, &contentLen)
			fmt.Printf("  id=%s nb=%s date=%s title=%q contentLen=%d\n", id, nbID, date, title, contentLen)
		}
		rows.Close()
	}

	fmt.Println("\n数据库检查完成。")
}
