# Báo cáo sửa lỗi thư viện, tài khoản và phiên

Phạm vi: nhánh `mobile`, sửa trực tiếp backend, web và Expo; không thêm thư viện, không chạy seed/reset/xóa dữ liệu thật. Những thay đổi ngữ pháp và mẫu nét viết có sẵn trong working tree được giữ nguyên.

## Nguyên nhân đã xác minh trong mã trước khi sửa

| Lỗi kiểm thử | Nguyên nhân thực tế | Sửa |
|---|---|---|
| Tài khoản khác thấy tài liệu riêng | API thư viện nhận `current_user` nhưng không truyền vào service; SQL đọc/sửa/xóa không kiểm tra chủ sở hữu; vector không có metadata quyền. Cache web cũng không được xóa khi đổi tài khoản. | Điều kiện quyền chung, kiểm tra cả SQL/vector, xóa cache theo tài khoản. |
| Tài liệu của tôi và hệ thống giống nhau | Backend chưa có trường phạm vi hay trường quyền trong response; bộ lọc `scope` phía client không được backend xử lý. | `scope` tường minh, migration và metadata quyền; bộ lọc hoạt động. |
| Thiếu sửa/xóa tài liệu riêng | Web/mobile đã có phần giao diện dựa vào quyền, nhưng backend không trả quyền. Hai khóa dịch nút sửa/xóa web còn thiếu. API sửa/xóa cũ lại cho phép thao tác trên mọi ID. | Trả quyền, bổ sung dịch và chặn sửa/xóa ngoài chủ sở hữu. |
| Tự thoát khỏi web | Access token mặc định hết hạn 30 phút, chưa có refresh; interceptor chuyển thẳng về `/login` khi 401, làm mất màn hình đang nhập. | Refresh xoay vòng, cảnh báo và đăng nhập lại tại chỗ, giữ route/bản nháp trong bộ nhớ. |
| Đăng ký bị điền thông tin tài khoản khác | Web không khai báo autofill riêng cho hai form và không reset form khi đổi tab; backend chưa kiểm tra độ dài username/password. Mobile đã có `autoComplete`, bổ sung `textContentType` và reset. | Thuộc tính đúng loại, reset trạng thái, kiểm tra lại đầu vào ở API. |

Điểm cần đính chính so với phỏng đoán ban đầu: trò chuyện hiện đã lọc SQL theo `user_id IS NULL` và loại một số loại tài liệu trước xếp hạng; không phải mọi truy vấn chat đều hoàn toàn không lọc. Đã đổi sang phạm vi tường minh và giữ chính sách chỉ dùng học liệu chung. Script seed còn kiểm tra nhầm `owner_id`, nay đã sửa để tránh đụng tài liệu riêng trùng tên.

## Kết quả kiểm tra

- Backend: **161 test đạt** trên SQLite tạm; gồm 10 test hồi quy mới và các test thư viện, trích xuất, sinh bài, chat, export cá nhân, dữ liệu và hội thoại liên quan. Có cảnh báo deprecation Pydantic/SQLAlchemy hiện hữu. Migration `0030` được thử hai lần và kiểm tra xóa chủ sở hữu trên cấu trúc cũ `SET NULL`.
- Web: **16 test đạt** trong 7 file; gồm transport phiên, nhiều 401 đồng thời, lỗi mạng, đổi tài khoản khi refresh đang chạy, autofill/reset, nhãn/phân quyền thư viện vi/en và kiểm tra tương thích API/game hub hiện có. Một số fixture SSR cũ thiếu provider/cache key đã được cập nhật cho đúng cấu trúc ứng dụng.
- Web: TypeScript, ESLint các file sản phẩm đã sửa và kiểm tra khóa dịch vi/en đạt. Build sản phẩm đạt khi xuất vào `tmp/scope-web-build`; thư mục `dist` cũ ban đầu bị EPERM. Vite còn cảnh báo kích thước bundle và dữ liệu Browserslist cũ.
- Mobile: `npm run check` đạt toàn bộ: TypeScript, ESLint, **181 test**, kiểm tra khóa dịch và nhãn giao diện. Có test đọc hạn JWT không phụ thuộc `atob` để hỗ trợ runtime native. Giao diện dùng bản dịch chung, theme token và layout hiện có; không thêm native dependency.
- `frontend npm run i18n:lint` toàn repo **chưa đạt** vì các nhãn viết cứng hiện hữu ngoài phạm vi, ví dụ `ErrorBoundary`, `InternshipRoleplay`, một số component ngữ pháp và nhắc học. Không đánh đồng kết quả này với kiểm tra khóa dịch: kiểm tra khóa dịch vi/en đạt.

Các lệnh kiểm chứng backend và web:

```powershell
# backend, dùng Python trong backend/venv
venv/Scripts/python.exe -m pytest tests/test_document_scope_sessions.py tests/test_library_content_generation.py tests/test_library_localization.py tests/test_library_extraction.py tests/test_data_setup.py tests/test_chat_quality.py tests/test_chat_v3.py tests/test_personal_export.py tests/test_chat_conversations.py -q -p no:cacheprovider
# frontend
node --test tests/authAutofill.test.mjs tests/authErrors.test.mjs tests/sessionTransport.test.mjs tests/libraryPermissions.test.mjs tests/apiClient.test.mjs tests/gameHub.test.mjs tests/minigames.test.mjs
npm run build -- --outDir ../tmp/scope-web-build
npm run i18n:check
```

## File thay đổi trong lượt này

Backend:

- `backend/alembic/versions/0030_document_scope_sessions.py` (mới), `backend/env.example`.
- `backend/app/models/database.py`, `backend/app/models/schemas.py`.
- `backend/app/core/auth.py`, `backend/app/core/config.py`.
- `backend/app/api/auth.py`, `backend/app/api/library.py`, `backend/app/api/grammar_practice.py`, `backend/app/api/listening.py`, `backend/app/api/chat.py`.
- `backend/app/services/document_access.py` và `auth_sessions.py` (mới); `library_service.py`, `vector_db.py`, `chat_knowledge.py`, `cv_service.py`, `data_setup.py` trong cùng thư mục.
- `backend/scripts/reindex_document_scope.py` (mới), `backend/scripts/seed_library_documents.py`, `backend/scripts/import_knowledge_library.py`.
- `backend/tests/test_document_scope_sessions.py` (mới), `backend/tests/test_chat_quality.py`, `backend/tests/test_data_setup.py`, `backend/tests/test_personal_export.py`.

Web:

- `frontend/src/App.tsx`, `frontend/src/components/SessionNotice.tsx` (mới).
- `frontend/src/pages/Login.tsx`, `frontend/src/pages/Library.tsx`.
- `frontend/src/services/auth.tsx`, `frontend/src/services/api.ts`, `frontend/src/services/sessionTransport.ts` (mới).
- `frontend/src/i18n/locales/vi/auth.json`, `frontend/src/i18n/locales/en/auth.json`, `frontend/src/i18n/locales/vi/common.json`, `frontend/src/i18n/locales/en/common.json`; giữ các thay đổi có sẵn trong hai `common.json`.
- `frontend/tests/authAutofill.test.mjs`, `sessionTransport.test.mjs`, `libraryPermissions.test.mjs`, `helpers/sessionHarness.mjs` (mới trong `frontend/tests`); `authErrors.test.mjs`, `apiClient.test.mjs`, `gameHub.test.mjs`, `minigames.test.mjs` trong cùng thư mục.

Mobile — **có ảnh hưởng ứng dụng Expo**:

- `mobile/app/_layout.tsx`.
- `mobile/src/api/client.ts`, `mobile/src/api/services.ts`.
- `mobile/src/auth/AuthProvider.tsx`, `mobile/src/auth/session.ts`, `mobile/src/auth/tokenExpiry.ts` (mới).
- `mobile/src/storage/secureToken.ts`, `mobile/src/storage/types.ts`.
- `mobile/src/screens/AuthScreen.tsx`, `mobile/src/screens/LibraryScreen.tsx`.
- `mobile/tests/session-refresh.test.ts` (mới).

Tài liệu: `docs/THU_VIEN_VA_PHIEN.md` và báo cáo này.

## Giới hạn, việc còn lại và quyết định

Chưa áp dụng migration/lập lại chỉ mục lên PostgreSQL thật; chưa kiểm thử Android/iPhone thật, tiện ích quản lý mật khẩu với tài khoản đã lưu, hoặc quan sát giao diện light/dark ở kích thước thiết bị thật. Các test HTTP dùng SQLite và adapter giả; không tuyên bố đã chạy Ollama hay embedding thật. Script đối chiếu metadata giữ embedding nên không cần gọi AI.

Không còn lỗi đã biết trong phạm vi này bị cố ý bỏ lại ở mã. Chưa sửa các nhãn viết cứng ngoài phạm vi vì hạn nộp và yêu cầu giới hạn thay đổi. Không cần quyết định bổ sung để xem xét bản sửa; thời hạn phiên mặc định 14 ngày có thể đổi bằng biến môi trường. Cần triển khai migration rồi đối chiếu chỉ mục trước khi mở backend mới cho người dùng. Xem tài liệu thuyết minh để biết thứ tự và chế độ kiểm tra trước khi ghi.
