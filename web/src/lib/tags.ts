import type { StyleTag } from '../providers/types';

export interface TagInsertion {
  value: string;
  /** 插入后光标应落的位置。 */
  caret: number;
}

/**
 * 把风格标签插入文本。整体风格标签放在开头，已有同类标签时替换而不是叠加；
 * 行内标签插到光标处（会替换选中的内容）。
 */
export function insertStyleTag(
  textarea: HTMLTextAreaElement | null,
  current: string,
  tag: StyleTag,
): TagInsertion {
  if (tag.placement === 'prefix') {
    const existing = /^\s*[（(][^（）()]*[)）]/.exec(current);
    const body = existing ? current.slice(existing[0].length) : current;
    return { value: `${tag.text}${body.replace(/^\s+/, '')}`, caret: tag.text.length };
  }
  const start = textarea ? textarea.selectionStart : current.length;
  const end = textarea ? textarea.selectionEnd : current.length;
  return {
    value: `${current.slice(0, start)}${tag.text}${current.slice(end)}`,
    caret: start + tag.text.length,
  };
}
