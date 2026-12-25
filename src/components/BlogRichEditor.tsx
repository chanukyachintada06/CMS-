import { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Code,
  Eye,
  FileCode2,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Pencil,
  Quote,
  Strikethrough,
  Underline,
  X,
} from 'lucide-react';
import { uploadBlogMediaToB2 } from '@/lib/b2';
import type { AiEnhanceTone } from '@/lib/ai';
import {
  LINK_PLATFORM_OPTIONS,
  detectLinkPlatform,
  hydrateExternalLinkLogos,
  type LinkPlatformId,
} from '@/lib/linkPlatforms';
import { getErrorMessage, uploadPublicPortfolioAsset } from '@/lib/supabase';
import {
  extractPlainTextFromBlog,
  isLikelyHtml,
  looksLikeMarkdown,
  markdownToBlogHtml,
  sanitizeBlogHtml,
} from '@/utils/blogContent';
import { useComposer } from '@/context/ComposerContext';
import { EnhanceWithAiControl } from '@/components/EnhanceWithAiControl';

type FontChoice = 'sans' | 'serif' | 'mono';
type BulletShape = 'disc' | 'circle' | 'chevron' | 'square';
type OrderedStyle = '1' | 'i' | 'I' | 'a' | 'A';

const ORDERED_CLASS_BY_TYPE: Record<OrderedStyle, string> = {
  '1': 'blog-ol-decimal',
  i: 'blog-ol-lower-roman',
  I: 'blog-ol-upper-roman',
  a: 'blog-ol-lower-alpha',
  A: 'blog-ol-upper-alpha',
};

interface BlogRichEditorProps {
  value: string;
  onChange: (nextHtml: string) => void;
  postTitle?: string;
  label?: string;
  aiFieldContext?: string;
  aiDefaultTone?: AiEnhanceTone;
  minHeightClass?: string;
  allowImageUpload?: boolean;
  showAiControl?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeInitialHtml(raw: string): string {
  if (!raw.trim()) return '';
  return isLikelyHtml(raw) ? raw : markdownToBlogHtml(raw);
}

export function BlogRichEditor({
  value,
  onChange,
  postTitle,
  label = 'Article Content (Rich Text Editor)',
  aiFieldContext,
  aiDefaultTone = 'technical',
  minHeightClass = 'min-h-[280px]',
  allowImageUpload = true,
  showAiControl = true,
}: BlogRichEditorProps) {
  const { pushToast } = useComposer();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastSyncedValueRef = useRef<string>('');

  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [fontChoice, setFontChoice] = useState<FontChoice>('sans');
  const [bulletShape, setBulletShape] = useState<BulletShape>('disc');
  const [orderedStyle, setOrderedStyle] = useState<OrderedStyle>('1');
  const [orderedStart, setOrderedStart] = useState<number>(1);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Hyperlink modal state
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkPlatform, setLinkPlatform] = useState<'auto' | LinkPlatformId>('auto');

  // Sync external value updates (loading a post, New Draft, or Enhance with AI apply)
  useEffect(() => {
    const normalized = normalizeInitialHtml(value);
    const fontMatch = normalized.match(/data-font="(sans|serif|mono)"/i);
    if (fontMatch && fontMatch[1]) {
      setFontChoice(fontMatch[1].toLowerCase() as FontChoice);
    } else if (!value.trim()) {
      setFontChoice('sans');
    }

    if (editorRef.current && normalized !== lastSyncedValueRef.current) {
      editorRef.current.innerHTML = normalized;
      lastSyncedValueRef.current = normalized;
    }
  }, [value]);

  useEffect(() => {
    if (mode !== 'preview' || !previewRef.current) return;
    hydrateExternalLinkLogos(previewRef.current);
  }, [mode, value]);

  const emitEditorChange = () => {
    if (!editorRef.current) return;
    const rawHtml = editorRef.current.innerHTML;
    lastSyncedValueRef.current = rawHtml;
    onChange(rawHtml);
  };

  const saveSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editorRef.current) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelection = () => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    if (!sel) return;
    if (savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const runExec = (command: string, commandValue?: string) => {
    if (mode !== 'edit') setMode('edit');
    restoreSelection();
    document.execCommand(command, false, commandValue);
    saveSelection();
    emitEditorChange();
  };

  const handleBlockFormat = (tag: 'p' | 'h1' | 'h2' | 'h3' | 'blockquote') => {
    runExec('formatBlock', tag === 'p' ? 'P' : tag.toUpperCase());
  };

  const getActiveListElement = (tagName: 'UL' | 'OL'): HTMLElement | null => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editorRef.current) return null;
    let node: Node | null = sel.anchorNode;
    while (node && node !== editorRef.current) {
      if (node instanceof HTMLElement && node.tagName === tagName) {
        return node;
      }
      node = node.parentNode;
    }
    return null;
  };

  const applyBulletShape = (shape: BulletShape) => {
    setBulletShape(shape);
    if (mode !== 'edit') setMode('edit');
    restoreSelection();
    let ul = getActiveListElement('UL');
    if (!ul) {
      document.execCommand('insertUnorderedList', false);
      ul = getActiveListElement('UL');
    }
    if (ul) {
      ul.setAttribute('data-bullet', shape);
      ul.classList.remove(
        'blog-bullet-disc',
        'blog-bullet-circle',
        'blog-bullet-chevron',
        'blog-bullet-square'
      );
      ul.classList.add(`blog-bullet-${shape}`);
    }
    saveSelection();
    emitEditorChange();
  };

  const applyOrderedStyle = (style: OrderedStyle, startVal = orderedStart) => {
    setOrderedStyle(style);
    if (mode !== 'edit') setMode('edit');
    restoreSelection();
    let ol = getActiveListElement('OL');
    if (!ol) {
      document.execCommand('insertOrderedList', false);
      ol = getActiveListElement('OL');
    }
    if (ol) {
      ol.setAttribute('type', style);
      ol.classList.remove(
        'blog-ol-decimal',
        'blog-ol-lower-roman',
        'blog-ol-upper-roman',
        'blog-ol-lower-alpha',
        'blog-ol-upper-alpha'
      );
      ol.classList.add(ORDERED_CLASS_BY_TYPE[style]);
      const safeStart = Math.max(1, Math.floor(Number(startVal) || 1));
      if (safeStart > 1) {
        ol.setAttribute('start', String(safeStart));
      } else {
        ol.removeAttribute('start');
      }
    }
    saveSelection();
    emitEditorChange();
  };

  const handleOrderedStartChange = (rawValue: string) => {
    const parsed = Math.max(1, Math.floor(Number(rawValue) || 1));
    setOrderedStart(parsed);
    const ol = getActiveListElement('OL');
    if (ol) {
      if (parsed > 1) {
        ol.setAttribute('start', String(parsed));
      } else {
        ol.removeAttribute('start');
      }
      emitEditorChange();
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      runExec(e.shiftKey ? 'outdent' : 'indent');
    }
  };

  const handleFontChange = (nextFont: FontChoice) => {
    setFontChoice(nextFont);
    if (!editorRef.current) return;

    const sel = window.getSelection();
    const hasSelectedText =
      sel &&
      sel.rangeCount > 0 &&
      !sel.getRangeAt(0).collapsed &&
      editorRef.current.contains(sel.getRangeAt(0).commonAncestorContainer);

    if (hasSelectedText && sel) {
      const selectedText = sel.toString();
      const html = `<span class="blog-font-${nextFont}" data-font="${nextFont}">${escapeHtml(selectedText)}</span>`;
      document.execCommand('insertHTML', false, html);
      emitEditorChange();
      return;
    }

    // Apply article-level font wrapper on root HTML so portfolio preserves it
    const inner = editorRef.current.innerHTML
      .replace(/^<div[^>]*data-font="(?:sans|serif|mono)"[^>]*>([\s\S]*)<\/div>$/i, '$1');
    const wrapped = `<div class="blog-font-${nextFont}" data-font="${nextFont}">${inner || '<p><br></p>'}</div>`;
    editorRef.current.innerHTML = wrapped;
    lastSyncedValueRef.current = wrapped;
    onChange(wrapped);
  };

  const handleInsertInlineCode = () => {
    restoreSelection();
    const sel = window.getSelection();
    const text = sel?.toString().trim() || 'code';
    document.execCommand(
      'insertHTML',
      false,
      `<code>${escapeHtml(text)}</code>&nbsp;`
    );
    emitEditorChange();
  };

  const handleInsertCodeBlock = () => {
    restoreSelection();
    const sel = window.getSelection();
    const text = sel?.toString().trim() || '// code snippet';
    document.execCommand(
      'insertHTML',
      false,
      `<pre><code>${escapeHtml(text)}</code></pre><p><br></p>`
    );
    emitEditorChange();
  };

  const openLinkModal = () => {
    saveSelection();
    const sel = window.getSelection();
    const selected = sel?.toString().trim() || '';
    setLinkText(selected);
    setLinkUrl('https://');
    setLinkPlatform('auto');
    setLinkModalOpen(true);
  };

  const handleConfirmLink = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = linkUrl.trim();
    if (!/^https?:\/\/|^\/(?!\/)/i.test(cleanUrl)) {
      pushToast('error', 'Enter a valid http://, https://, or relative URL.');
      return;
    }
    const label = linkText.trim() || cleanUrl;
    const isExternal = /^https?:\/\//i.test(cleanUrl);
    const resolvedPlatform = isExternal
      ? detectLinkPlatform(cleanUrl, linkPlatform === 'auto' ? null : linkPlatform)
      : '';
    const extraAttrs = isExternal
      ? ` data-platform="${escapeHtml(resolvedPlatform)}" class="blog-ext-link"`
      : '';
    setLinkModalOpen(false);
    restoreSelection();
    document.execCommand(
      'insertHTML',
      false,
      `<a href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer"${extraAttrs}>${escapeHtml(label)}</a>&nbsp;`
    );
    emitEditorChange();
  };

  const handleInlineImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingImage(true);
    let imageUrl = '';
    let viaB2 = false;

    try {
      const b2Res = await uploadBlogMediaToB2(file, 'inline');
      imageUrl = b2Res.url;
      viaB2 = true;
    } catch {
      try {
        imageUrl = await uploadPublicPortfolioAsset(file, 'blog');
      } catch (fallbackErr) {
        pushToast('error', getErrorMessage(fallbackErr, 'Image upload failed.'));
        setUploadingImage(false);
        return;
      }
    }

    const altText = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    if (mode !== 'edit') setMode('edit');
    restoreSelection();
    document.execCommand(
      'insertHTML',
      false,
      `<p><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(altText)}" draggable="false" /></p><p><br></p>`
    );
    emitEditorChange();
    pushToast(
      'success',
      viaB2
        ? 'Inserted image uploaded to Backblaze B2.'
        : 'Inserted image via Supabase Storage fallback (configure B2 in Profile & Security for Backblaze).'
    );
    setUploadingImage(false);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const plainText = e.clipboardData?.getData('text/plain') || '';
    const htmlData = e.clipboardData?.getData('text/html') || '';
    if (!plainText) return;

    // Detect if pasted clipboard is plain Markdown or unformatted wrapper HTML containing Markdown
    const hasRichHtmlFormatting =
      htmlData &&
      /<\/?(h[1-4]|strong|b|em|i|u|s|del|ul|ol|li|blockquote|pre|code|a|img|table)\b/i.test(
        htmlData
      );

    if (!hasRichHtmlFormatting && looksLikeMarkdown(plainText)) {
      e.preventDefault();
      const converted = sanitizeBlogHtml(markdownToBlogHtml(plainText));
      document.execCommand('insertHTML', false, converted);
      saveSelection();
      emitEditorChange();
    }
  };

  const toolbarBtnClass =
    'cms-btn-secondary inline-flex h-7 w-7 items-center justify-center rounded text-xs disabled:opacity-40';

  const previewHtml = sanitizeBlogHtml(value);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
          {label}
        </label>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium ${
              mode === 'edit' ? 'cms-tab-active' : 'cms-tab'
            }`}
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium ${
              mode === 'preview' ? 'cms-tab-active' : 'cms-tab'
            }`}
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            <span>Live Preview</span>
          </button>
        </div>
      </div>

      {/* Formatting Toolbar */}
      {mode === 'edit' && (
        <div className="cms-surface-subtle flex flex-wrap items-center gap-1.5 rounded-t-lg px-2.5 py-2 border-b-0">
          <select
            value={fontChoice}
            onChange={(e) => handleFontChange(e.target.value as FontChoice)}
            aria-label="Article font family"
            className="cms-input h-7 rounded px-2 font-mono text-[11px]"
          >
            <option value="sans">Font: Sans</option>
            <option value="serif">Font: Serif</option>
            <option value="mono">Font: Mono</option>
          </select>

          <select
            defaultValue="p"
            onChange={(e) => {
              handleBlockFormat(e.target.value as 'p' | 'h1' | 'h2' | 'h3');
              e.target.value = 'p';
            }}
            aria-label="Heading level"
            className="cms-input h-7 rounded px-2 font-mono text-[11px]"
          >
            <option value="p">Paragraph</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
          </select>

          <span className="mx-0.5 h-4 w-px bg-zinc-300 dark:bg-white/15" aria-hidden="true" />

          <button
            type="button"
            title="Bold"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runExec('bold')}
            className={toolbarBtnClass}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Italic"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runExec('italic')}
            className={toolbarBtnClass}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Underline"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runExec('underline')}
            className={toolbarBtnClass}
          >
            <Underline className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Strikethrough"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runExec('strikeThrough')}
            className={toolbarBtnClass}
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-zinc-300 dark:bg-white/15" aria-hidden="true" />

          <button
            type="button"
            title="Bullet List"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyBulletShape(bulletShape)}
            className={toolbarBtnClass}
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <select
            value={bulletShape}
            onMouseDown={() => saveSelection()}
            onChange={(e) => applyBulletShape(e.target.value as BulletShape)}
            aria-label="Bullet list shape"
            title="Bullet list shape"
            className="cms-input h-7 rounded px-1.5 font-mono text-[11px]"
          >
            <option value="disc">• Disc</option>
            <option value="circle">○ Circle</option>
            <option value="chevron">&gt; Chevron</option>
            <option value="square">▪ Square</option>
          </select>

          <button
            type="button"
            title="Numbered List"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyOrderedStyle(orderedStyle, orderedStart)}
            className={toolbarBtnClass}
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
          <select
            value={orderedStyle}
            onMouseDown={() => saveSelection()}
            onChange={(e) => applyOrderedStyle(e.target.value as OrderedStyle, orderedStart)}
            aria-label="Ordered list style"
            title="Ordered list style"
            className="cms-input h-7 rounded px-1.5 font-mono text-[11px]"
          >
            <option value="1">1, 2, 3</option>
            <option value="i">i, ii, iii</option>
            <option value="I">I, II, III</option>
            <option value="a">a, b, c</option>
            <option value="A">A, B, C</option>
          </select>
          <input
            type="number"
            min={1}
            max={999}
            value={orderedStart}
            onMouseDown={() => saveSelection()}
            onChange={(e) => handleOrderedStartChange(e.target.value)}
            aria-label="Ordered list start number"
            title="Start / jump numbering"
            className="cms-input h-7 w-12 rounded px-1.5 text-center font-mono text-[11px]"
          />

          <button
            type="button"
            title="Indent (Tab)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runExec('indent')}
            className={toolbarBtnClass}
          >
            <IndentIncrease className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Outdent (Shift+Tab)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runExec('outdent')}
            className={toolbarBtnClass}
          >
            <IndentDecrease className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Blockquote"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleBlockFormat('blockquote')}
            className={toolbarBtnClass}
          >
            <Quote className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Inline Code"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertInlineCode}
            className={toolbarBtnClass}
          >
            <Code className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Code Block"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertCodeBlock}
            className={toolbarBtnClass}
          >
            <FileCode2 className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-zinc-300 dark:bg-white/15" aria-hidden="true" />

          <button
            type="button"
            title="Insert Hyperlink"
            onMouseDown={(e) => e.preventDefault()}
            onClick={openLinkModal}
            className={toolbarBtnClass}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>

          {allowImageUpload && (
            <label
              title="Insert Image (Backblaze B2)"
              onMouseDown={() => saveSelection()}
              className="cms-btn-secondary inline-flex h-7 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{uploadingImage ? 'Uploading...' : 'Image'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={uploadingImage}
                onChange={handleInlineImageUpload}
                className="hidden"
              />
            </label>
          )}
        </div>
      )}

      {/* Hyperlink Modal */}
      {linkModalOpen && (
        <div className="cms-surface-subtle rounded-lg p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Insert Hyperlink
            </span>
            <button
              type="button"
              onClick={() => setLinkModalOpen(false)}
              className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              type="text"
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              placeholder="Anchor label text"
              className="cms-input rounded-md px-2.5 py-1.5 text-xs"
            />
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com"
              className="cms-input rounded-md px-2.5 py-1.5 font-mono text-xs"
            />
            <select
              value={linkPlatform}
              onChange={(e) => setLinkPlatform(e.target.value as 'auto' | LinkPlatformId)}
              aria-label="Platform logo badge"
              className="cms-input rounded-md px-2.5 py-1.5 text-xs"
            >
              {LINK_PLATFORM_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLinkModalOpen(false)}
              className="cms-btn-secondary rounded-md px-2.5 py-1 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmLink}
              className="cms-btn-primary rounded-md px-3 py-1 text-[11px] font-semibold"
            >
              Insert Link
            </button>
          </div>
        </div>
      )}

      {/* Editable Surface or Live Preview */}
      {mode === 'edit' ? (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={emitEditorChange}
          onPaste={handlePaste}
          onKeyDown={handleEditorKeyDown}
          onBlur={saveSelection}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          aria-label={label}
          className={`cms-input blog-prose blog-font-${fontChoice} ${minHeightClass} max-h-[520px] overflow-y-auto rounded-b-lg p-4 text-sm focus:outline-none`}
        />
      ) : (
          <div
          ref={previewRef}
          className={`cms-surface-subtle blog-prose blog-font-${fontChoice} ${minHeightClass} max-h-[520px] overflow-y-auto rounded-lg p-5`}
          dangerouslySetInnerHTML={{
            __html:
              previewHtml ||
              '<p class="text-zinc-400">Nothing written yet. Switch to Write to begin drafting.</p>',
          }}
        />
      )}

      {/* Enhance with AI */}
      {showAiControl && (
        <EnhanceWithAiControl
          value={extractPlainTextFromBlog(value)}
          fieldContext={
            aiFieldContext ||
            `Technical blog article content (preserve structure and clarity)${postTitle ? ` titled "${postTitle}"` : ''}`
          }
          defaultTone={aiDefaultTone}
          onApply={(enhancedText) => {
            const nextHtml = sanitizeBlogHtml(enhancedText);
            lastSyncedValueRef.current = nextHtml;
            if (editorRef.current) {
              editorRef.current.innerHTML = nextHtml;
            }
            onChange(nextHtml);
          }}
        />
      )}
    </div>
  );
}
