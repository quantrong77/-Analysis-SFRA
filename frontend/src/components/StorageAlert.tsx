/** Shown above every screen while something the user did is not stored. */
import type { useFileStore } from "../storage/useFileStore";

export default function StorageAlert({ files, onRetry }: { files: ReturnType<typeof useFileStore>; onRetry: () => void }) {
  const { editsError, storeError, setStoreError, unsaved } = files;
  if (!editsError && !storeError && !unsaved.count) return null;
  return (
    <section className="panel error storage-error" role="alert">
      {editsError && <p>{editsError}</p>}
      {unsaved.count > 0 && (
        <p>
          Không lưu được {unsaved.count} file đo vào trình duyệt: {unsaved.reason}. Các file này vẫn dùng được bây giờ nhưng sẽ mất khi tải lại trang;
          Sao lưu (.zip) ở mục Thiết bị để giữ lại.
        </p>
      )}
      {storeError && <p>{storeError}</p>}
      <div className="row gap wrap">
        {(editsError || unsaved.count > 0) && <button onClick={onRetry}>Thử lưu lại</button>}
        {storeError && <button onClick={() => setStoreError("")}>Đóng</button>}
      </div>
    </section>
  );
}
