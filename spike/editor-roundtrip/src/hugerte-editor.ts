// Candidate B: HugeRTE (TinyMCE 6 fork), configured to keep arbitrary HTML and inline SVG.
import hugerte from 'hugerte';
import 'hugerte/models/dom';
import 'hugerte/themes/silver';
import 'hugerte/icons/default';
import 'hugerte/plugins/table';
import 'hugerte/plugins/lists';
import 'hugerte/plugins/link';
import 'hugerte/plugins/image';
import 'hugerte/plugins/code';
import 'hugerte/skins/ui/oxide/skin.min.css';
import contentUiCss from 'hugerte/skins/ui/oxide/content.min.css?inline';
import contentCss from 'hugerte/skins/content/default/content.min.css?inline';
import { initialBody, register } from './harness';
import { sanitizeBody } from './sanitize';

const SVG_TAGS = 'svg,g,defs,linearGradient,radialGradient,stop,rect,circle,ellipse,line,polyline,polygon,path,text,tspan,use,symbol,title,desc,clipPath,mask,pattern,marker,image';

const [editor] = await hugerte.init({
  target: document.querySelector<HTMLElement>('#editor')!,
  height: 700,
  menubar: false,
  plugins: 'table lists link image code',
  toolbar: 'undo redo | blocks | bold italic underline strikethrough | forecolor backcolor | bullist numlist | table link image | code',
  skin: false,
  content_css: false,
  content_style: `${contentUiCss}\n${contentCss}`,
  valid_elements: '*[*]',
  extended_valid_elements: `${SVG_TAGS.split(',').map((t) => `${t}[*]`).join(',')},style[*],details[*],summary[*],input[*]`,
  custom_elements: 'notwik-unknown',
  valid_children: '+body[style],+div[style],+p[svg],+li[input]',
  verify_html: false,
  entity_encoding: 'raw',
  convert_urls: false,
  forced_root_block: 'p',
  paste_remove_styles_if_webkit: false,
  paste_webkit_styles: 'all',
  paste_preprocess: (_editor: unknown, args: { content: string }) => { args.content = sanitizeBody(args.content); },
});

editor.setContent(initialBody());

register({
  name: 'hugerte',
  getBody: () => editor.getContent(),
  setBody: (html) => { editor.setContent(sanitizeBody(html)); },
  selectText: (text) => {
    const doc = editor.getDoc();
    const walker = doc.createTreeWalker(editor.getBody(), NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const idx = (n as Text).data.indexOf(text);
      if (idx >= 0) {
        const rng = doc.createRange();
        rng.setStart(n, idx);
        rng.setEnd(n, idx + text.length);
        editor.focus();
        editor.selection.setRng(rng);
        return;
      }
    }
    throw new Error(`text not found: ${text}`);
  },
  paste: (html) => {
    editor.focus();
    editor.selection.select(editor.getBody(), true);
    editor.selection.collapse(false);
    editor.execCommand('mceInsertClipboardContent', false, { html });
  },
});
