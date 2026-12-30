# Cấp độ minigame — 06/12/2026

## Nguyên nhân đã xác minh

- Modal web duyệt `allowedLevels()` nên chỉ vẽ N5–N3 với tài khoản N3, ẩn N2/N1.
  Nút cấp độ lại lấy `disabled` từ lượng dữ liệu, vì vậy N5/N4 có biểu tượng
  khóa dù không vượt trình độ người học. Màn hình chơi và Expo cũng trộn hai
  khái niệm này.
- Danh mục thật có 79 kanji N5, 166 kanji N4 nhưng **0 từ độc lập** ở cả hai
  cấp. Các ví dụ N5/N4 trong từ điển là câu hoàn chỉnh, có dấu câu/khoảng trắng;
  bộ tạo danh mục loại chúng đúng theo yêu cầu từ độc lập. Bảy trò dùng từ vì
  vậy chỉ có N3. Không phải lỗi chỉ cần bật nút là chơi được.
- Expo còn dựng kho riêng từ ví dụ API; chỉ thêm từ vào danh mục web sẽ không
  sửa được bản di động. Backend cũng cần bản đóng gói tương ứng để nhận diện
  nguồn từ khi ghi lỗi/ôn tập và tạo câu từ vựng hằng ngày.

## Đã sửa

- Modal web, bộ chọn trong ván và Expo hiển thị đủ **N5, N4, N3, N2, N1**.
  Chỉ cấp cao hơn trình độ hiện tại có khóa và bị vô hiệu hóa; ví dụ N3 chỉ
  khóa N2/N1. Không tự nâng trình độ khi thiếu dữ liệu; URL yêu cầu cấp quá
  cao vẫn được giới hạn bởi chính sách có sẵn. Backend đăng ký ván đã có
  kiểm tra trình độ và vẫn giữ nguyên.
- Cấp được phép nhưng chưa đủ dữ liệu vẫn chọn được; báo thiếu dữ liệu riêng
  và không bắt đầu một ván rỗng. Không dùng biểu tượng khóa trình độ cho nó.
- Bổ sung **75 từ N5, 70 từ N4**, có cách đọc và nghĩa Việt, từ tập con
  [OpenJLPT đã ghim](https://github.com/evanclan/OpenJLPT/tree/c42fd9fa3777bfc1775446f7c418d549dfd6e4cf).
  Nghĩa được biên tập; không tự sinh bằng AI, không tách đoán từ trong câu,
  không đổi nhãn từ N3. Giữ nguyên 367 từ N3 và toàn bộ kanji/nét có sẵn.
  Giấy phép/ghi công và thay đổi dữ liệu ở `shared-games/VOCABULARY_LICENSE.md`.
- Expo trộn đúng tập từ bổ sung **cùng cấp đã chọn** vào kho được chuẩn bị.
  Backend nhận bản `minigame_words.json` đồng bộ để các ID mới hoạt động trong
  chức năng ôn tập và dữ liệu hằng ngày. API cũ, ID từ N3 và dữ liệu cá nhân
  được giữ; không migration hay lệnh xóa DB.
- Thay chú thích xu minh họa sai trong modal bằng quy tắc xu thực tế đã có.
  Không đổi thuật toán hoặc hạn mức xu. Nhãn giao diện mới dùng khóa chung vi/en,
  màu sắc tiếp tục dùng theme hiện tại, kiểm tra cả sáng/tối và màn hình nhỏ.

## Số mục thực tế trước → sau

Đếm ở mức khó thường, cách đọc, hiragana. Các trò có tiêu chí chọn khác nhau:
ghép từ chỉ nhận từ toàn kanji có đủ thành phần cùng cấp; tìm từ lọc độ dài và
trùng cách đọc; thiếu nét lọc số nét. Vì vậy không cộng các hàng thành tổng từ.

| Trò | N5 trước → sau | N4 trước → sau | N3 giữ nguyên | N2 | N1 |
|---|---:|---:|---:|---:|---:|
| Kanji rơi | 79 → 79 | 166 → 166 | 366 | 0 | 0 |
| Nối từ | 0 → 75 | 0 → 70 | 367 | 0 | 0 |
| Mật mã Kana | 0 → 75 | 0 → 70 | 367 | 0 | 0 |
| Chuỗi nhớ Kana | 0 → 75 | 0 → 70 | 367 | 0 | 0 |
| Ghép từ/nghĩa | 0 → 75 | 0 → 70 | 362 | 0 | 0 |
| Xưởng ghép kanji | 0 → 38 | 0 → 25 | 97 | 0 | 0 |
| Tìm từ | 0 → 72 | 0 → 64 | 339 | 0 | 0 |
| Ninja | 0 → 75 | 0 → 70 | 367 | 0 | 0 |
| Thiếu nét | 78 → 78 | 160 → 160 | 341 | 0 | 0 |

Cả 9 trò đều đủ điều kiện N5/N4 ở dễ, thường, khó; đã kiểm tra cả hai kiểu
đáp án/cả hai bảng kana khi áp dụng. Các nhóm cấp JLPT của nguồn là dữ liệu
cộng đồng, không phải danh sách thi chính thức.

## File thay đổi trong lượt này

Sản phẩm và dữ liệu:

- `frontend/src/components/gameHub/LevelSelectModal.tsx`
- `frontend/src/components/minigames/GameFrame.tsx`
- `frontend/src/i18n/locales/vi/common.json`
- `frontend/src/i18n/locales/en/common.json`
- `mobile/src/screens/MiniGamesScreen.tsx`
- `mobile/src/screens/MiniGameScreen.tsx`
- `mobile/src/features/minigames/pool.ts`
- `shared-games/catalog.json`
- `shared-games/vocabulary-n5-n4.json`
- `shared-games/VOCABULARY_LICENSE.md`
- `backend/app/data/minigame_words.json`
- `scripts/build_minigame_catalog.py`
- `scripts/audit_minigame_levels.mjs`

Kiểm thử:

- `shared-games/tests/level-policy.test.mjs`
- `shared-games/tests/rules.test.mjs`
- `shared-games/tests/wave2.test.mjs`
- `shared-games/tests/progression.test.mjs`
- `shared-games/tests/lower-level-games.test.mjs`
- `backend/tests/test_minigame_vocabulary_levels.py`
- `frontend/tests/gameHub.test.mjs`
- `frontend/tests/minigames.test.mjs`
- `frontend/tests/game-levels-browser.mjs`
- `frontend/tests/game-levels-live-browser.mjs`
- `frontend/tests/fixtures/game-levels-review.html`
- `mobile/tests/minigames-catalog.test.ts`
- `mobile/tests/minigame-level-picker.test.ts`

## Kết quả kiểm tra thật

- **93 test shared-games đạt**. Bao gồm tạo ván 9 trò × 2 cấp × 3 độ khó ×
  2 kiểu đáp án × 2 bảng kana × 8 seed, kiểm tra không lấy từ cấp khác; hoàn
  thành Mật mã và Xưởng ghép ở N5/N4. Các test cũ đã được cập nhật vì kho
  N5/N4 trước đây được kỳ vọng là rỗng.
- **102 test backend đạt**: 57 test danh mục đồng bộ/checksum, nhận diện từ mới
  trong ôn tập, minigame rewards và practice repairs; thêm 45 test hằng ngày và
  chọn câu để kiểm tra ảnh hưởng của kho từ mới. Còn cảnh báo deprecation
  Pydantic/SQLAlchemy sẵn có. Không dùng DB thật để cấp xu kiểm thử.
- **2 nhóm test web SSR đạt**: catalog, điều kiện cấp, hiển thị 9 trò vi/en,
  giữ các đường dẫn cũ. Sửa harness cũ để có QueryClientProvider và kiểm tra
  đúng thuộc tính `selected` của option.
- **200 test Expo đạt**, typecheck, lint và kiểm tra i18n đạt. Test mới render
  bộ chọn thật với cả 5 trình độ tài khoản, xác nhận đủ 5 option/khóa đúng,
  bắt đầu màn chơi Mật mã N5 và N4; bộ nạp API chuẩn bị dữ liệu cùng cấp cho
  các trò khác cũng được kiểm tra.
- Web TypeScript, lint các file sản phẩm sửa, `i18n:check` và build đạt. Build
  vẫn có cảnh báo bundle lớn/Browserslist cũ. Lint toàn repo web chưa sạch từ
  các file ngoài phạm vi như báo cáo ngữ pháp trước; không báo kiểm tra đó đạt.
- Chrome fixture: **45 tổ hợp trò/trình độ** hiện đủ 5 nút và khóa đúng;
  **18 ván** (9 trò × N5/N4) bắt đầu được bằng engine thật, API ví/xu mô phỏng.
  Kiểm tra 320/390/768/1440 px, sáng/tối, chuyển Anh không thiếu khóa dịch.
- Chrome **trang thật `localhost:3000/games`**, không adapter: mở modal cả 9
  trò, xác nhận 5 cấp theo tài khoản; URL Mật mã N5/N4 mở đúng cấp và có nút
  bắt đầu khả dụng. Không tạo round nhận xu hoặc thay đổi ví trong lượt này.
- Tạo lại danh mục hai lần cho kết quả **giống hệt từng byte**; script kiểm
  tra bản đóng gói backend đạt. Không cài thư viện mới.

Ảnh và log: `tmp/game-levels-ui/`, `tmp/game-levels-live-ui/`,
`tmp/minigame-level-audit.json`, `tmp/minigame-web-tests.log` (không đưa vào Git).

## Giới hạn và quyết định

- N2/N1 hiện chưa có kho dữ liệu cho 9 trò. Vẫn hiển thị, chỉ khóa theo trình
  độ; nếu tài khoản đủ trình độ thì chọn được nhưng thấy báo thiếu dữ liệu và
  không thể bắt đầu ván rỗng. Lượt này bổ sung N5/N4 đúng lỗi được báo, không
  giả dữ liệu N2/N1.
- Thay đổi **ảnh hưởng Expo**. Đã kiểm tra component, kho API và typecheck;
  chưa kiểm tra thủ công bằng thiết bị Android/iPhone thật.
- Không có câu hỏi cần quyết định để hoàn tất sửa N5/N4. Nếu cần mở chơi N2/N1,
  cần bổ sung riêng từ vựng, kanji và dữ liệu nét tương ứng.
