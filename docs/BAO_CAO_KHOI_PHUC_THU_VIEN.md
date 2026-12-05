# Khôi phục thư viện và thu gọn thống kê — 05/12/2026

## Nguyên nhân thật

Kiểm tra trực tiếp PostgreSQL `localhost/senpai_db`: bảng `documents` vẫn có **35 tài liệu**, nhưng revision đang là **0029**, chưa chạy migration **0030**, nên thiếu cột `documents.scope` mà mã phân quyền mới truy vấn.

Cả service lẫn API danh sách/thống kê đều bắt lỗi chung rồi trả HTTP 200 với danh sách rỗng hoặc số 0. Vì thế giao diện hiển thị như mất dữ liệu thay vì thông báo lỗi tải. Kiểm thử đã tái hiện đúng tình huống thiếu cột và chứng minh lớp API cũng che lỗi do service phát ra.

## Đã xử lý

- Sao lưu toàn bộ cơ sở dữ liệu bằng `pg_dump` trước khi áp dụng **migration 0030 hiện có**, không seed, không reset, không xóa tài liệu, không tạo migration mới.
- Sau migration: **34 tài liệu hệ thống**, **1 tài liệu cá nhân**; giữ nguyên chủ sở hữu, nội dung và ID. Đối chiếu tất cả các trường cũ trước/sau bằng SHA-256 đều là `311f1bbe922300262ccaaf0e76f7589559c81b44c5c027f97ca5f5ec71f49d5d`.
- Danh sách/thống kê lỗi truy vấn nay trả **503 `library_unavailable`**, rollback giao dịch lỗi; API không đổi thành kết quả thành công rỗng. Cơ sở dữ liệu thực sự trống vẫn trả 0 bình thường. Không đổi hợp đồng response khi thành công hay nới quyền xem tài liệu riêng.
- Web giữ đúng ba ô **Tổng tài liệu**, **Loại tài liệu**, **Cấp độ JLPT**; bỏ chú thích dưới các ô và bỏ ô **Đoạn đã lập chỉ mục**. Một cột trên điện thoại, ba cột từ màn hình nhỏ dạng tablet trở lên; giữ token theme sáng/tối.
- Khi tải lỗi, không hiển thị dòng đếm 0 tài liệu hay các ô thống kê 0 gây nhầm lẫn. Thông báo lỗi mới có bản dịch vi/en dùng chung.

Bản sao lưu: `tmp/library-scope-recovery-20261205T031517Z/database.dump` (953.482 byte). Các file `before.json` và `after.json` cùng thư mục lưu kết quả đối chiếu; bản sao lưu chứa dữ liệu tài khoản, chỉ lưu cục bộ.

## Kiểm tra đã chạy

- **API đang chạy trên localhost:8000**: danh sách và thống kê phạm vi hệ thống cùng trả HTTP 200 và **34 tài liệu**; 5 loại, 3 cấp JLPT (N5=20, N4=9, N3=5). Phạm vi cá nhân/tất cả khớp quyền của tài khoản kiểm tra; tài liệu hệ thống trả `can_edit=false`, `can_delete=false`. Chỉ gửi GET, không tạo/sửa/xóa dữ liệu trong bước này.
- **37 kiểm thử backend đạt**, gồm 3 kiểm thử mới về schema thiếu/503 và cơ sở dữ liệu trống hợp lệ; các kiểm thử phạm vi hai tài khoản, thư viện, tạo bài từ thư viện đạt. Còn cảnh báo deprecation Pydantic/SQLAlchemy có sẵn.
- Kiểm thử web `libraryPermissions.test.mjs` đạt cho **vi/en**: ba nhãn thống kê, không còn mô tả/ô đoạn chỉ mục, lỗi không hiển thị như thư viện rỗng, quyền sửa/xóa tài liệu riêng vẫn đúng.
- TypeScript, ESLint `Library.tsx`, kiểm tra khóa dịch web và Expo đạt. Build web xuất vào `tmp/library-recovery-web-build`; còn cảnh báo bundle lớn và Browserslist cũ.
- Chrome thật với fixture: **vi/en**, sáng/tối, **320/390/768/1440 px** đều hiển thị đúng ba ô, không còn chú thích/ô đoạn chỉ mục và không tràn ngang. Ảnh và kết quả ở `tmp/library-recovery-ui/`. Dữ liệu fixture chỉ kiểm tra bố cục; con số 34 được kiểm tra riêng qua API thật.

## File thay đổi

- `backend/app/api/library.py`
- `backend/app/services/library_service.py`
- `backend/tests/test_library_load_failure.py` (mới)
- `frontend/src/pages/Library.tsx`
- `frontend/src/i18n/locales/vi/errors.json`
- `frontend/src/i18n/locales/en/errors.json`
- `frontend/tests/libraryPermissions.test.mjs`
- `frontend/tests/library-recovery-browser.mjs` (mới)
- `docs/BAO_CAO_KHOI_PHUC_THU_VIEN.md` (báo cáo này)

Các script audit/sao lưu/đối chiếu trong `tmp/` là hiện vật kiểm tra cục bộ. Migration `0030_document_scope_sessions.py` được áp dụng nhưng không sửa nội dung trong lượt này.

**Ảnh hưởng Expo:** không sửa màn hình native; Expo dùng chung API nên cũng đọc lại được tài liệu hệ thống và nhận thông báo dịch khi API gặp lỗi. Thay đổi bố cục ba ô chỉ áp dụng web. Không có câu hỏi cần quyết định hay lỗi chưa sửa trong phạm vi yêu cầu này.
