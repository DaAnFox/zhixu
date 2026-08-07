package main

import (
	"log"
	"net/http"
	"os"

	"zhixu/data"
	"zhixu/server"
)

func main() {
	if err := data.InitDB(); err != nil {
		log.Fatal("db init:", err)
	}
	defer data.Close()
	// 开发入口:直接从磁盘读取前端产物 dist 内容
	r := server.NewRouter(os.DirFS("frontend/dist"))
	log.Println("dev server: http://127.0.0.1:17321")
	if err := http.ListenAndServe("127.0.0.1:17321", r); err != nil {
		log.Fatal("listen:", err)
	}
}
