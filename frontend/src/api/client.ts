import axios from 'axios'
import {message} from 'ant-design-vue'

export const http = axios.create({
  baseURL: '/api',
  timeout: 20000,
})

http.interceptors.response.use(
  (resp) => resp.data,
  (err) => {
    const msg = err.response?.data?.error?.message ?? '网络请求失败'
    message.error(msg)
    return Promise.reject(err)
  }
)
