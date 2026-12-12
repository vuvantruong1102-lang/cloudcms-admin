import { useCallback, useRef, useState } from 'react';

/**
 * ImportArticle — Import gói bài viết (.zip) do ChatGPT tạo vào CloudCMS.
 *
 * Luồng: kéo-thả / chọn file .zip -> gọi /api/import/preview để xem trước
 *        -> bấm "Import" -> gọi /api/import/article (tạo bài nháp, đẩy ảnh lên R2).
 *
 * Cắm vào app:
 *   <ImportArticle
 *      apiBase={API_BASE}              // vd "https://cloudcms-api.<...>.workers.dev"
 *      token={authToken}              // JWT Bearer token của admin đang đăng nhập
 *      onImported={(r) => navigate(`/posts/${r.id}`)}  // optional
 *   />
 *
 * Nếu không truyền apiBase/token, component tự đọc từ localStorage
 * (các key phổ biến). Chỉnh getApiBase()/getToken() bên dưới nếu dự án
 * bạn dùng key khác.
 */

type ImportResult = {
  ok: boolean;
  id: string;
  slug: string;
  status: string;
  seo_score: number;
  word_count: number;
  reading_time: number;
  image_count: number;
  featured_image_url: string | null;
  category_id: string | null;
  tag_count: number;
};

type PreviewResult = {
  ok: boolean;
  title: string;
  slug: string;
  excerpt: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  focusKeyword: string | null;
  category: string | null;
  tags: string[];
  coverImage: string | null;
  hasContentHtml: boolean;
  imageCount: number;
  imageFiles: string[];
  faqCount: number;
  duplicate: { post_id: string; slug: string; created_at: number } | null;
};

type Props = {
  apiBase?: string;
  token?: string;
  /** Gọi khi import thành công, nhận kết quả để điều hướng tới trang sửa bài. */
  onImported?: (result: ImportResult) => void;
};

// ---- Fallback lấy cấu hình từ localStorage nếu không truyền props ----
function getApiBase(explicit?: string): string {
  if (explicit) return explicit.replace(/\/$/, '');
  const fromEnv =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE) || '';
  const fromLs =
    localStorage.getItem('apiBase') ||
    localStorage.getItem('API_BASE') ||
    localStorage.getItem('cloudcms_api_base') ||
    '';
  return (fromEnv || fromLs || '').replace(/\/$/, '');
}

function getToken(explicit?: string): string {
  if (explicit) return explicit;
  return (
    localStorage.getItem('token') ||
    localStorage.getItem('auth_token') ||
    localStorage.getItem('cloudcms_token') ||
    localStorage.getItem('jwt') ||
    ''
  );
}

export default function ImportArticle({ apiBase, token, onImported }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [force, setForce] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const base = getApiBase(apiBase);
  const authToken = getToken(token);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    setForce(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const pickFile = (f: File | null) => {
    setError(null);
    setResult(null);
    setPreview(null);
    if (!f) return;
    if (!/\.zip$/i.test(f.name)) {
      setError('Vui lòng chọn file .zip do ChatGPT tạo ra.');
      return;
    }
    setFile(f);
    void doPreview(f);
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0] ?? null;
    pickFile(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function doPreview(f: File) {
    if (!base) { setError('Chưa cấu hình API base.'); return; }
    if (!authToken) { setError('Chưa đăng nhập (thiếu token).'); return; }
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const res = await fetch(`${base}/api/import/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Xem trước thất bại');
      setPreview(data as PreviewResult);
    } catch (e: any) {
      setError(e?.message || String(e));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function doImport() {
    if (!file || !base || !authToken) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('status', status);
      if (force) fd.append('force', '1');
      const res = await fetch(`${base}/api/import/article`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        body: fd,
      });
      const data = await res.json();
      if (res.status === 409 && data?.error === 'duplicate') {
        setError(
          `Bài này có vẻ đã import trước đó (slug: ${data?.existing?.slug}). ` +
          `Tích "Import lại dù trùng" rồi thử lại nếu bạn vẫn muốn tạo bản mới.`
        );
        return;
      }
      if (!res.ok) throw new Error(data?.error || 'Import thất bại');
      setResult(data as ImportResult);
      onImported?.(data as ImportResult);
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  const adminPostUrl = result ? `/posts/${result.id}` : '#';

  return (
    <div className="ia-wrap">
      <style>{IA_CSS}</style>

      <div className="ia-head">
        <h2>Import bài viết từ ChatGPT</h2>
        <p>Kéo-thả hoặc chọn gói <code>.zip</code> (chứa <code>article.json</code>, <code>content.html</code>, ảnh). Ảnh sẽ được tự động đẩy lên media (R2) và bài tạo ra ở dạng <strong>nháp</strong> để bạn duyệt.</p>
      </div>

      {/* Dropzone */}
      {!result && (
        <div
          className={`ia-drop ${dragOver ? 'ia-drop--over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
          />
          <div className="ia-drop-icon">⬆️</div>
          <div className="ia-drop-title">{file ? file.name : 'Nhập gói dữ liệu bài viết'}</div>
          <div className="ia-drop-sub">{file ? `${(file.size / 1024).toFixed(0)} KB` : 'article.zip'}</div>
        </div>
      )}

      {busy && <div className="ia-status">Đang xử lý…</div>}
      {error && <div className="ia-error">⚠ {error}</div>}

      {/* Preview */}
      {preview && !result && (
        <div className="ia-card">
          <h3>Xem trước</h3>
          {preview.duplicate && (
            <div className="ia-warn">
              Bài này có thể đã được import (slug <code>{preview.duplicate.slug}</code>).
            </div>
          )}
          <table className="ia-table">
            <tbody>
              <Row label="Tiêu đề" value={preview.title} />
              <Row label="Slug" value={preview.slug} />
              <Row label="SEO title" value={preview.metaTitle} />
              <Row label="Meta description" value={preview.metaDescription} />
              <Row label="Focus keyword" value={preview.focusKeyword} />
              <Row label="Danh mục" value={preview.category} />
              <Row label="Tags" value={preview.tags.join(', ') || '—'} />
              <Row label="Ảnh bìa" value={preview.coverImage} />
              <Row label="Số ảnh trong gói" value={String(preview.imageCount)} />
              <Row label="Có content.html" value={preview.hasContentHtml ? 'Có' : 'Không (dùng bodyHtml)'} />
              <Row label="Số câu FAQ" value={String(preview.faqCount)} />
            </tbody>
          </table>

          <div className="ia-actions">
            <label className="ia-radio">
              <input type="radio" name="ia-status" checked={status === 'draft'} onChange={() => setStatus('draft')} />
              Lưu nháp (khuyên dùng)
            </label>
            <label className="ia-radio">
              <input type="radio" name="ia-status" checked={status === 'published'} onChange={() => setStatus('published')} />
              Xuất bản ngay
            </label>
          </div>

          {preview.duplicate && (
            <label className="ia-check">
              <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
              Import lại dù trùng
            </label>
          )}

          <div className="ia-btn-row">
            <button className="ia-btn ia-btn--ghost" onClick={reset} disabled={busy}>Chọn file khác</button>
            <button className="ia-btn ia-btn--primary" onClick={doImport} disabled={busy}>
              {busy ? 'Đang import…' : 'Import bài viết'}
            </button>
          </div>
        </div>
      )}

      {/* Result */}
      {result && (
        <div className="ia-card ia-card--ok">
          <h3>✅ Import thành công</h3>
          <table className="ia-table">
            <tbody>
              <Row label="Slug" value={result.slug} />
              <Row label="Trạng thái" value={result.status === 'published' ? 'Đã xuất bản' : 'Bản nháp'} />
              <Row label="Điểm SEO" value={`${result.seo_score}/100`} />
              <Row label="Số từ" value={String(result.word_count)} />
              <Row label="Thời gian đọc" value={`${result.reading_time} phút`} />
              <Row label="Ảnh đã đẩy lên R2" value={String(result.image_count)} />
              <Row label="Số tag" value={String(result.tag_count)} />
            </tbody>
          </table>
          {result.featured_image_url && (
            <img className="ia-cover" src={result.featured_image_url} alt="Ảnh bìa" />
          )}
          <div className="ia-btn-row">
            <button className="ia-btn ia-btn--ghost" onClick={reset}>Import bài khác</button>
            <a className="ia-btn ia-btn--primary" href={adminPostUrl}>Mở bài để chỉnh sửa</a>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <tr>
      <th>{label}</th>
      <td>{value && value.trim() ? value : <span className="ia-muted">—</span>}</td>
    </tr>
  );
}

const IA_CSS = `
.ia-wrap{max-width:720px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;color:#10233f}
.ia-head h2{margin:0 0 6px;font-size:22px}
.ia-head p{margin:0 0 18px;color:#64748b;font-size:14px;line-height:1.6}
.ia-head code{background:#f1f5f9;padding:1px 6px;border-radius:5px;font-size:13px}
.ia-drop{border:2px dashed #cbd5e1;border-radius:14px;padding:40px 20px;text-align:center;cursor:pointer;background:#f8fafc;transition:.15s}
.ia-drop:hover,.ia-drop--over{border-color:#dc143b;background:#fff4f6}
.ia-drop-icon{font-size:30px}
.ia-drop-title{font-size:16px;font-weight:700;margin-top:10px}
.ia-drop-sub{font-size:13px;color:#94a3b8;margin-top:4px}
.ia-status{margin:14px 0;color:#475569;font-size:14px}
.ia-error{margin:14px 0;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:9px;color:#b91c1c;font-size:14px;line-height:1.5}
.ia-warn{margin:0 0 12px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;color:#92400e;font-size:13px}
.ia-card{margin-top:18px;border:1px solid #e2e8f0;border-radius:14px;padding:22px}
.ia-card--ok{border-color:#bbf7d0;background:#f0fdf4}
.ia-card h3{margin:0 0 14px;font-size:17px}
.ia-table{width:100%;border-collapse:collapse;font-size:14px}
.ia-table th{text-align:left;width:40%;padding:8px 10px;color:#64748b;font-weight:600;vertical-align:top;border-bottom:1px solid #eef2f7}
.ia-table td{padding:8px 10px;border-bottom:1px solid #eef2f7;word-break:break-word}
.ia-muted{color:#cbd5e1}
.ia-actions{display:flex;gap:18px;margin:16px 0 6px;flex-wrap:wrap}
.ia-radio,.ia-check{font-size:14px;display:flex;align-items:center;gap:7px;cursor:pointer}
.ia-check{margin:8px 0}
.ia-btn-row{display:flex;gap:10px;margin-top:18px;flex-wrap:wrap}
.ia-btn{padding:11px 18px;border-radius:9px;font-size:14px;font-weight:700;border:0;cursor:pointer;text-decoration:none;display:inline-block;line-height:1.4}
.ia-btn--primary{background:#dc143b;color:#fff}
.ia-btn--ghost{background:#fff;border:1px solid #cbd5e1;color:#10233f}
.ia-btn:disabled{opacity:.55;cursor:not-allowed}
.ia-cover{display:block;max-width:100%;border-radius:10px;margin:14px 0 0}
`;
