import { describe, it, expect } from 'vitest'
import { isEmptyDiary, shouldShowDiaryOnTree } from '../notes'
import type { data } from '../../../wailsjs/go/models'

function makeDiary(content: string, date = '2026-08-06'): data.Diary {
  return {
    id: '1',
    notebookId: 'nb1',
    date,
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

describe('shouldShowDiaryOnTree', () => {
  const TODAY = '2026-08-06'

  it('非空日记（历史日期）显示', () => {
    expect(shouldShowDiaryOnTree(makeDiary('<p>有内容</p>', '2026-07-15'), TODAY)).toBe(true)
  })
  it('非空日记（今天）显示', () => {
    expect(shouldShowDiaryOnTree(makeDiary('<p>有内容</p>', TODAY), TODAY)).toBe(true)
  })
  it('空日记（历史日期）不显示', () => {
    expect(shouldShowDiaryOnTree(makeDiary('<p></p>', '2026-07-15'), TODAY)).toBe(false)
  })
  it('空日记（今天）显示', () => {
    expect(shouldShowDiaryOnTree(makeDiary('<p></p>', TODAY), TODAY)).toBe(true)
  })
  it('今天有标题但正文空仍显示（标题不参与判空）', () => {
    const d = makeDiary('', TODAY)
    d.title = '2026年8月6日 周四 我的标题'
    expect(shouldShowDiaryOnTree(d, TODAY)).toBe(true)
  })
})
