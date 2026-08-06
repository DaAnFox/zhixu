import { describe, it, expect } from 'vitest'
import { isEmptyDiary } from '../notes'
import type { data } from '../../../wailsjs/go/models'

function makeDiary(content: string): data.Diary {
  return {
    id: '1',
    notebookId: 'nb1',
    date: '2026-08-06',
    title: '2026年8月6日 周四',
    weather: null,
    mood: null,
    content,
    tags: [],
    createdAt: '',
    updatedAt: '',
  } as unknown as data.Diary
}

describe('isEmptyDiary', () => {
  it('空字符串视为空', () => {
    expect(isEmptyDiary(makeDiary(''))).toBe(true)
  })
  it('纯空白视为空', () => {
    expect(isEmptyDiary(makeDiary('   \n\t  '))).toBe(true)
  })
  it('纯HTML标签无文本视为空', () => {
    expect(isEmptyDiary(makeDiary('<p></p><br/>'))).toBe(true)
  })
  it('仅nbsp实体视为空', () => {
    expect(isEmptyDiary(makeDiary('<p>&nbsp;&ensp;</p>'))).toBe(true)
  })
  it('有文本视为非空', () => {
    expect(isEmptyDiary(makeDiary('<p>hello</p>'))).toBe(false)
  })
  it('有中文视为非空', () => {
    expect(isEmptyDiary(makeDiary('<p>你好世界</p>'))).toBe(false)
  })
  it('只有标题但正文空视为空（标题不参与判空）', () => {
    const d = makeDiary('')
    d.title = '2026年8月6日 周四 我的自定义标题'
    expect(isEmptyDiary(d)).toBe(true)
  })
  it('带标签但正文空视为空', () => {
    const d = makeDiary('<p></p>')
    d.tags = ['工作', '重要']
    expect(isEmptyDiary(d)).toBe(true)
  })
})
