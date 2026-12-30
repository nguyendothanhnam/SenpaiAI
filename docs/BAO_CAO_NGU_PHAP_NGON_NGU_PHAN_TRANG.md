# Sửa giao diện ngữ pháp, ngôn ngữ và phân trang — 05/12/2026

## Nguyên nhân đã xác minh

1. Dữ liệu ngữ pháp đóng gói chỉ có giải thích tiếng Anh và `examples.en`,
   không có `examples.vi`. API bài học chưa nhận ngôn ngữ; giao diện Việt dùng
   `vi || en`, nên hiện nội dung Anh dù các nhãn đã là tiếng Việt.
2. Trang bài học còn nhánh hiển thị ngang/lưới và bộ chọn chế độ. Mặc định cũ
   là 15; tùy chọn 10 lưu trong trình duyệt vẫn được khôi phục. Phân trang chỉ
   có nút, chưa có ô đến trang.
3. Các phần trong ảnh 3 là các khối giao diện riêng: `AnalysisEvidence`, danh
   sách bộ AI đã lưu và biểu mẫu tạo câu hỏi từ Library. Không cần xóa dữ liệu
   hoặc tuyến API để bỏ các khối này.
4. Sau phản hồi rằng trang vẫn tiếng Anh, đã kiểm tra API đang chạy thực tế:
   có hai backend cùng dùng cổng 8000. Backend kiểm thử cũ do tôi để lại nghe ở
   `127.0.0.1:8000`, che backend `--reload --host 0.0.0.0` của người dùng. OpenAPI
   của tiến trình cũ không có tham số `language`, nên bỏ qua tham số mới và trả
   tiếng Anh. Đã xác minh command line rồi dừng đúng hai tiến trình cũ; giữ
   backend tự nạp lại mã của người dùng. Lượt trước kiểm tra fixture và
   hàm/API cô lập đã bỏ sót tình trạng tiến trình thật này.

## Đã sửa

- Chỉ hiển thị lưới: hai cột trên màn hình rộng, một cột trên màn hình nhỏ.
  Bỏ bộ chuyển ngang/lưới.
- Cố định 20 mẫu/trang, bỏ bộ chọn số mẫu và dòng thống kê trên phân trang.
  Không đọc lại số mẫu cũ đã lưu. Vị trí được nhớ theo tài khoản.
- Ô nhập trang nằm ngay tại mỗi dấu “…” giữa các nút trang, không có hàng
  nhập riêng. Nhấn Enter hoặc rời ô có số hợp lệ để chuyển; chỉ nhận trang từ
  1 đến trang cuối. Hai dấu “…” ở trang giữa nhập độc lập. Đổi tìm kiếm/bộ lọc
  đưa về trang 1; giới hạn trang cuối khi dữ liệu giảm.
- API danh sách, chi tiết và bài tiếp theo nhận `language=vi|en`. Web/Expo gửi
  ngôn ngữ đang chọn; khóa bộ nhớ đệm cũng chứa ngôn ngữ. API cũ không truyền
  ngôn ngữ vẫn dùng tùy chọn tài khoản hoặc bản Anh nếu chưa có tùy chọn.
  Đổi phiên bản khóa bộ nhớ đệm để không giữ lại phản hồi Anh từ backend cũ.
- Bổ sung JSON tiếng Việt ngoại tuyến cho 904 bài và 3.509 ví dụ. Bản Nhật,
  cách đọc, bản Anh và nguồn/giấy phép được giữ. Không cập nhật DB; chỉ thay
  nội dung trả về nếu chuỗi gốc còn khớp chính xác bộ dữ liệu đã ghim. Nội
  dung riêng/custom hoặc đã được sửa không bị thay bằng bản dịch của nguồn cũ.
- Dịch riêng từng câu để giảm bỏ vế; cấu trúc ngữ pháp dùng bảng thuật ngữ cố
  định. Đã hiệu chỉnh các mẫu/ví dụ trong ảnh và một số trường hợp thấy lỗi.
  Chi tiết bài có nhãn bản dịch tự động. Không gọi mô hình/dịch trực tuyến
  khi mở trang; không thêm dependency chạy cho web/backend/Expo.
- Bỏ khối giải thích cách tính độ khó/chẩn đoán, độ tin cậy/báo bản dịch sai,
  danh sách bộ AI đã lưu, biểu mẫu tạo bài từ Library trên các giao diện liên
  quan. Luồng phân tích, từ vựng, bản dịch câu, gợi ý tài liệu ngữ pháp và buổi
  luyện thường vẫn còn. Backend và các bộ đã lưu không bị xóa.

## File thay đổi trong lượt này

Backend và dữ liệu:

- `backend/app/api/grammar_lessons.py`
- `backend/app/services/grammar_localization.py`
- `backend/app/data/grammar_vi.json`
- `backend/app/data/grammar_vi_overrides.json`
- `backend/app/data/grammar_vi_terms.json`
- `backend/app/data/grammar_vi.README.md`
- `backend/scripts/build_grammar_vi.py`
- `backend/tests/test_grammar_localization.py`
- `backend/tests/test_bundled_grammar.py`

Web:

- `frontend/src/pages/GrammarLessons.tsx`
- `frontend/src/pages/grammarLessons.css`
- `frontend/src/pages/Grammar.tsx`
- `frontend/src/pages/GrammarPractice.tsx`
- `frontend/src/components/grammar/GrammarLessonModal.tsx`
- `frontend/src/components/grammar/GrammarPageJump.tsx`
- `frontend/src/utils/grammarLessons.ts`
- `frontend/src/i18n/locales/vi/common.json`
- `frontend/src/i18n/locales/en/common.json`
- `frontend/tests/grammarLessons.test.mjs`
- `frontend/tests/grammarLessons-utils.test.mjs`
- `frontend/tests/grammar-browser.mjs`
- `frontend/tests/grammar-analysis-browser.mjs`
- `frontend/tests/grammar-live-browser.mjs`
- `frontend/tests/fixtures/grammar-review.html`
- `frontend/tests/fixtures/grammar-practice-review.html`

Expo:

- `mobile/src/features/phase2/useRememberedPage.ts`
- `mobile/src/screens/GrammarLessonScreen.tsx`
- `mobile/src/screens/GrammarScreen.tsx`
- `mobile/tests/grammar-revisions.test.ts`

Các thay đổi hằng ngày/audio/bộ lọc từ lượt trước vẫn giữ nguyên; không tính
chúng thành sửa mới của báo cáo này. Không thêm migration, không chạy lệnh xóa
dữ liệu. Không commit/push mới trong lượt này.

## Kết quả kiểm tra thật

- Backend ở lượt trước: **147 passed**. Chạy 9 nhóm test localization, bundled grammar,
  lessons, practice, analyzer, analysis language, grounded grammar, pipeline,
  practice repairs. Có cảnh báo deprecation Pydantic/SQLAlchemy hiện hữu.
- Lượt bổ sung này: **23 passed**, gồm localization, bundled grammar và API
  lessons, có thêm hiệu chỉnh nghĩa/cấu trúc/ví dụ của các mẫu trong ảnh.
- Test dữ liệu kiểm tra đủ 5 cấp, nghĩa/cấu trúc/ghi chú và toàn bộ ví dụ;
  giữ nguyên các đoạn tiếng Nhật, giữ bản Anh, không sửa input, không dịch đè
  nội dung đã sửa, không gọi mạng. HTTP test kiểm tra danh sách/chi tiết/next,
  ngôn ngữ tài khoản, chọn Anh, mã 422 cho ngôn ngữ không hợp lệ và DB không đổi.
- Đọc DB thực tế bằng transaction chỉ đọc: **904/904** bài được bản địa hóa,
  **3.509/3.509** ví dụ có nghĩa Việt; rollback sau khi đọc.
- Web: **13/13** test bài học, phân trang/tìm kiếm và gợi ý tài liệu đạt.
  TypeScript, ESLint các file sản phẩm sửa trong lượt này, `i18n:check` đạt.
  `npm run build` đạt; vẫn có cảnh báo bundle lớn/Browserslist cũ. Lượt build
  đầu bị sandbox chặn tạo `dist/archviz`; đã chạy lại được với quyền phù hợp.
- Expo: **199/199** test đạt; typecheck, lint và kiểm tra i18n đạt. Có test mới
  cho cố định 20 dù đã lưu kích thước khác, nhớ trang theo tài khoản, nội dung Việt/Anh và
  khóa bộ nhớ đệm theo ngôn ngữ.
- Chrome thực: 18 tổ hợp theme/chế độ sáng tối/kích thước cho trang bài học
  (classic/than-khe/sakura, 320/768/1440 px), 11 luồng gồm nhập trang, giới
  hạn trang, bỏ chế độ ngang, đổi ngôn ngữ nội dung, tìm kiếm, mở chi tiết,
  lưu tiến độ/nhấp lặp/lỗi lưu, phát giọng Nhật và liên kết bài luyện.
- Chrome phân tích/luyện tập: kiểm tra 320/390/768/1440 px, sáng/tối cho phân
  tích; kết quả luật hiện trước AI, bản dịch/từ vựng còn nguyên, đổi ngôn ngữ,
  AI timeout; các khối yêu cầu đã biến mất và trang luyện không còn tải danh
  sách Library/bộ AI để dựng các khối bị bỏ. Các trình duyệt này dùng fixture
  HTTP rõ ràng; không coi là đánh giá chất lượng mô hình trên dữ liệu thật.
- Bổ sung Chrome với trang/API thật, không adapter fixture:
  `http://localhost:3000/grammar/lessons`, API ở `localhost:8000/api` và proxy
  `localhost:3000/api` đều trả nghĩa Việt cho đủ 139 mẫu N3. 20 nghĩa trên DOM
  khớp phản hồi API thật. Đã lưu kích thước cũ 10 vào profile Chrome kiểm thử
  và xác nhận vẫn hiện 20. Trang 7 có 19 mẫu; 999 bị từ chối; trang 4 có hai ô
  “…” nhập độc lập; quay về 1 có 20. Chi tiết hiện đúng nghĩa/ví dụ Việt từ
  API. Không gửi yêu cầu ghi tiến độ bài học. Đã kiểm tra 320/390/768/1440 px.
  Mã làm test ngắn hạn chỉ truyền trong bộ nhớ, không in log và được gỡ khỏi
  profile kiểm thử khi xong. Test mới cũng kiểm tra OpenAPI có `language` để
  phát hiện trường hợp backend cũ còn chạy.
- Ảnh và kết quả máy nằm trong `tmp/grammar-ui-review/` và
  `tmp/grammar-analysis-ui/` (không đưa vào Git). Ảnh trang thật và kết quả ở
  `tmp/grammar-live-ui/`; phản hồi API thật ở `tmp/grammar-live-response.json`.

## Giới hạn và việc chưa đạt

- Tiếng Việt phần lớn là bản dịch tự động, **chưa được giáo viên duyệt toàn
  bộ**. Các test chứng minh đủ dữ liệu, đúng ngôn ngữ và không thay bản Nhật;
  không chứng minh mọi câu dịch đúng nghĩa. Nhãn này được hiện trong chi tiết;
  bản Anh vẫn có thể xem khi đổi giao diện sang Anh.
- Lint toàn repo web chưa sạch: 2 lỗi/3 cảnh báo tại `EtiquetteAudio.ts`,
  `InterviewRoom3D.tsx`, `KanjiLookupScope.tsx`, `Placement.tsx`, ngoài phạm vi
  sửa lần này. `i18n:lint` toàn repo cũng còn báo các chuỗi viết trực tiếp
  trong ErrorBoundary, internship, SessionResult, Quiz, RemindersSettings…
  Không báo hai kiểm tra toàn repo này là đạt. Các nhãn thêm mới dùng khóa
  chung Việt/Anh và `i18n:check` đạt.
- Chưa kiểm tra thủ công bằng Android/iPhone thật; đã kiểm tra component và
  typecheck Expo. Thay đổi có ảnh hưởng ứng dụng di động như danh sách file trên.
- Không có quyết định nào đang chặn việc dùng các sửa đổi này. Nếu muốn dùng
  nội dung như giáo trình đã kiểm duyệt, cần một lượt biên tập tiếng Việt riêng.

Cách tạo lại và ghi công nội dung: xem `backend/app/data/grammar_vi.README.md`.
