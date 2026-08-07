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

	// 清空知识模块所有数据（分类、文档、反向链接）
	res, err := db.Exec("DELETE FROM knowledge_categories")
	if err != nil {
		fmt.Println("清理 categories 失败:", err)
		os.Exit(1)
	}
	n, _ := res.RowsAffected()
	fmt.Printf("已清理 knowledge_categories: %d 条\n", n)

	res, err = db.Exec("DELETE FROM knowledge_documents")
	if err != nil {
		fmt.Println("清理 documents 失败:", err)
		os.Exit(1)
	}
	n, _ = res.RowsAffected()
	fmt.Printf("已清理 knowledge_documents: %d 条\n", n)

	res, err = db.Exec("DELETE FROM backlinks")
	if err != nil {
		fmt.Println("清理 backlinks 失败:", err)
		os.Exit(1)
	}
	n, _ = res.RowsAffected()
	fmt.Printf("已清理 backlinks: %d 条\n", n)

	// 验证
	var c1, c2, c3 int
	db.QueryRow("SELECT COUNT(*) FROM knowledge_categories").Scan(&c1)
	db.QueryRow("SELECT COUNT(*) FROM knowledge_documents").Scan(&c2)
	db.QueryRow("SELECT COUNT(*) FROM backlinks").Scan(&c3)
	fmt.Printf("\n验证: categories=%d documents=%d backlinks=%d\n", c1, c2, c3)
	fmt.Println("知识模块数据库已清空。")
}
