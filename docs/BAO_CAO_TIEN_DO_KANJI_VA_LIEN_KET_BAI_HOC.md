# Lưu tiến độ Kanji và mở đúng bài học — 06/12/2026

## Nguyên nhân thật

1. `KanjiStudy.jsx` chỉ dùng `useState([])` cho danh sách `reviewed`. Nút
   “Đã ôn · Chữ tiếp” và quiz đúng chỉ sửa mảng trong bộ nhớ, không gọi API
   hay ghi bộ nhớ bền vững. Rời trang/tải lại làm mất số chữ đã ôn.
2. Backend tạo liên kết `/kanji?mode=study&search=倒&level=N3`, nhưng màn học
   web chỉ khởi tạo bộ lọc từ `character`. `search` bị bỏ qua nên danh sách
   vẫn ở index 0, tức chữ đầu tiên `才`. Ngoài ra trạng thái mode/chữ chỉ được
   đọc một lần lúc mount nên cần xử lý cả chuyển query trong cùng trang.

## Đã sửa

- Lưu dấu xác nhận ôn bằng API có đăng nhập, theo cặp tài khoản/chữ. Chỉ ghi
  khi người học bấm xác nhận hoặc trả lời đúng quiz nhanh trong màn Học chữ.
  Mở nghĩa, mở bài từ bài hằng ngày hoặc trả lời sai không tự đánh dấu.
- GET `/kanji-study/progress` chỉ đọc tiến độ của tài khoản hiện tại;
  PUT `/kanji-study/progress/{character}` xác nhận một chữ. Cấp độ lấy từ từ
  điển phía máy chủ, không lấy tùy ý từ client. Gửi lại cùng chữ không tạo
  bản ghi hay tăng số đếm lần nữa. Xóa tài khoản sẽ xóa dấu ôn theo FK CASCADE.
- Web đọc trạng thái đã lưu, giữ nhãn/số đếm sau khi quay lại/tải trang, chọn
  chữ chưa ôn để tiếp tục nếu không có liên kết chỉ định. Khi lưu lỗi, chưa
  tăng tiến độ hay chuyển chữ; có nút thử lại. Khi chưa đọc được tiến độ,
  hiển thị trạng thái chưa tải được, không thay bằng số 0 giả.
- Liên kết mới chứa `character` và giữ alias `search` cùng giá trị cho các
  bản ứng dụng cũ. Web và Expo nhận cả hai kiểu liên kết, bao gồm phản hồi
  hằng ngày cũ đã lưu. Không đổi cấu trúc hay xóa đáp án hằng ngày cũ.
- Tra đúng chữ qua API từ điển để xác định cấp thực tế; không phụ thuộc vào
  cấp trên URL hoặc cấp tài khoản. Ví dụ `日` ghi nhầm level N3 vẫn mở ở N5.
  Chọn đúng vị trí trong cả bộ Kanji thay vì về chữ đầu; mở sẵn nghĩa/cách
  đọc của chữ cần xem. URL chữ khác trong cùng trang vẫn đổi đúng mục tiêu.
  Chữ không tồn tại/không hợp lệ có thông báo, không âm thầm mở chữ đầu.
- **Có ảnh hưởng Expo:** liên kết mở chi tiết đúng chữ; thêm xác nhận “Đã ôn”
  ở chi tiết và nhãn/số đếm đã ôn ở danh sách. Dùng chung tiến độ tài khoản
  với web. Không thay cách chấm hoặc điểm thưởng bài tập hằng ngày.

## Migration và an toàn dữ liệu

- Migration mới **0034**, kế tiếp **0033**, thêm bảng
  `user_kanji_study_progress`. Nếu bảng đã tồn tại thì không tạo/xóa lại.
  Đã test hàm upgrade hai lần trong DB kiểm thử và áp dụng vào DB dự án;
  `alembic current` thực tế là **0034 (head)**.
- Không chạy downgrade hay lệnh xóa dữ liệu dự án. Các test xóa tài khoản
  dùng riêng SQLite trong bộ nhớ để kiểm chứng cascade.
- Lượt ôn trước đây đã mất khỏi bộ nhớ khi đóng trang **không có nguồn dữ
  liệu để khôi phục tự động**. Không tự cộng số đã ôn dựa trên suy đoán.

## File thay đổi trong lượt này

Backend:

- `backend/app/models/database.py`
- `backend/app/api/kanji_study.py`
- `backend/app/main.py`
- `backend/app/services/answer_explanations.py`
- `backend/alembic/versions/0034_kanji_study_progress.py`
- `backend/tests/test_kanji_study_progress.py`
- `backend/tests/test_practice_repairs.py`

Web:

- `frontend/src/components/kanji/KanjiStudy.jsx`
- `frontend/src/features/kanji/study.ts`
- `frontend/src/services/kanjiStudy.ts`
- `frontend/src/pages/Kanji.jsx`
- `frontend/src/i18n/locales/vi/common.json`
- `frontend/src/i18n/locales/en/common.json`
- `frontend/tests/kanjiStudy.test.mjs`
- `frontend/tests/kanjiStudyUI.test.mjs`
- `frontend/tests/kanji-study-progress-browser.mjs`
- `frontend/tests/kanji-study-live-browser.mjs`
- `frontend/tests/fixtures/kanji-study-progress.html`
- `frontend/tests/fixtures/kanji-study-data.json`

Expo:

- `mobile/src/api/kanjiStudy.ts`
- `mobile/src/features/phase2/lessonDestination.ts`
- `mobile/src/screens/KanjiDetailScreen.tsx`
- `mobile/src/screens/KanjiScreen.tsx`
- `mobile/tests/practiceRepairs.test.ts`
- `mobile/tests/kanji-study-progress.test.ts`

Giữ nguyên các thay đổi từ các lượt trước; không commit/push mới trong lượt này.

## Kết quả kiểm tra thật

- **56 test backend đạt**, gồm API tiến độ mới, practice repairs và daily
  task. Kiểm tra hai tài khoản, bản ghi đọc lại qua session DB mới, trùng
  yêu cầu, chữ không hợp lệ, không ghi khi chỉ đọc, xóa tài khoản cascade,
  liên kết đúng từng glyph/cấp và migration chạy lại. Còn cảnh báo deprecation
  Pydantic/SQLAlchemy có sẵn.
- **2 nhóm test web đạt**, gồm 612 chữ tạo quiz cùng cấp, cơ chế ẩn/hiện
  nghĩa, chỉ xác nhận/quiz đúng mới tăng tiến độ, nhận `character`/`search`.
- **201 test Expo đạt**. Test mới kiểm tra lưu lỗi/thử lại, mở lại chi tiết
  vẫn đã ôn, tài khoản khác chưa được đánh dấu. Typecheck, lint và i18n Expo
  đạt; web typecheck, lint các file sửa và kiểm tra khóa dịch đạt.
- Build web đạt; còn cảnh báo bundle lớn và dữ liệu Browserslist cũ. Lint
  toàn repo web có lỗi cũ ngoài phạm vi như báo cáo trước; không báo kiểm tra
  toàn repo đó đạt.
- Chrome dùng component và adapter rõ ràng: lưu rồi tải lại cả trang vẫn
  giữ tiến độ; tài khoản thứ hai tách biệt; lỗi lưu không chuyển chữ/tăng
  số; thử lại thành công; quiz sai không ghi, quiz đúng ghi đúng chữ. Bấm
  liên kết thật từ `AnswerExplanation` lần lượt mở `倒`, `葉`, `日`; kiểm tra
  cả kiểu URL cũ/mới, cấp sai, chuyển query liên tiếp và chữ không tồn tại.
  Kiểm tra sáng/tối tại 320/390/768/1440 px không tràn ngang.
- **Chrome trang thật `localhost:3000` và API thật**, không adapter:
  `倒` mở ở vị trí **236/367**, `葉` mở đúng chữ tương ứng; `日` về N5 dù URL
  ghi N3. Nghĩa/cách đọc được mở sẵn và số ôn khớp API của tài khoản. Không
  gửi yêu cầu đánh dấu ôn hoặc tạo tiến độ giả cho tài khoản thật khi smoke.

Ảnh/log kiểm tra: `tmp/kanji-study-progress-ui/`, `tmp/kanji-study-live-ui/`,
`tmp/kanji-study-tests.log` (không đưa vào Git). Mã test đăng nhập ngắn hạn
chỉ truyền trong bộ nhớ và được gỡ khỏi profile Chrome kiểm thử sau khi xong.

## Giới hạn và câu hỏi

- Không phục hồi được các lượt ôn cũ đã mất vì bản cũ không từng lưu chúng.
- Chưa kiểm tra trực tiếp bằng thiết bị Android/iPhone thật; đã kiểm tra
  component, liên kết, typecheck và bộ test Expo.
- Không có câu hỏi cần quyết định để hoàn tất hai lỗi này. Không thêm thư viện.
