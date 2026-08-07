package server

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// OK 返回统一成功 JSON。
func OK(c *gin.Context, data any) {
	c.JSON(http.StatusOK, gin.H{"data": data})
}

// Fail 返回统一错误 JSON {error:{code,message}}。
func Fail(c *gin.Context, status int, code, message string) {
	c.AbortWithStatusJSON(status, gin.H{
		"error": gin.H{"code": code, "message": message},
	})
}

// 由具体 handler 调用的简写。
func badRequest(c *gin.Context, msg string) { Fail(c, http.StatusBadRequest, "bad_request", msg) }
func notFound(c *gin.Context, msg string)   { Fail(c, http.StatusNotFound, "not_found", msg) }
func internal(c *gin.Context, msg string)   { Fail(c, http.StatusInternalServerError, "internal", msg) }
