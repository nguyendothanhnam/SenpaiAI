# Tra kanji chưa biết và cấp độ minigame

Ngày kiểm tra: 05/12/2026. Nhánh `mobile`. Sửa trực tiếp trong dự án; giữ các thay đổi A–D và những thay đổi có sẵn. Không thêm thư viện, không đổi checkpoint, không chạy migration hoặc xóa dữ liệu nghiệp vụ. Phần E không cần migration.

## Nguyên nhân đã xác minh trước khi sửa

| Lỗi | Bằng chứng trong mã/dữ liệu | Cách sửa |
|---|---|---|
| Người không biết chữ vẫn phải nhập/chọn chữ | Web `Kanji.jsx` dùng chữ được chọn sẵn làm `target_kanji`, gửi cấp độ của chữ đó khi nhận dạng; tự chọn kết quả đầu khi điểm ≥0,65. Các đường tra theo thông tin rời rạc chưa có bộ lọc kết hợp. | Luồng tra riêng, không gửi chữ đích, không tự chọn; tra nghĩa, cách đọc, thành phần hình, số nét và cấp độ. Chạm ứng viên mở thẻ chú thích có cách đọc, nghĩa, ví dụ, ghi chú và liên kết học. Expo mở màn hình chi tiết tương ứng. |
| Nhận dạng sai, giao diện kết luận quá chắc | CNN có 612 nhãn N5–N3. Hàm `predict_kanji` không dùng hình học các nét; cách xếp hạng cũ chỉ cộng điểm CNN, số nét, cấp độ và tần suất. `confidence` đã là điểm cộng trọng số, chưa phải xác suất đã hiệu chuẩn. | Nhánh `lookup_mode=true` kết hợp hình bóng, số nét và ghép nét không phụ thuộc thứ tự/chiều vẽ. Hiển thị danh sách cùng **điểm phù hợp**, giải thích không phải xác suất đúng. |
| Nghi ngờ kích thước khung/chuẩn hóa | Canvas web và bộ xuất PNG Expo đã đưa hình về khung vuông 256, giữ tỷ lệ. Bộ tiền xử lý CNN cũng cắt vùng mực và căn giữa. Không có bằng chứng để kết luận kích thước khung là nguyên nhân chính. | Tái sử dụng chuẩn hóa giữ tỷ lệ toàn chữ, lấy mẫu theo chiều dài nét; kiểm thử dịch chuyển, thay kích thước, đảo thứ tự và chiều vẽ. Không đổi cách chấm thứ tự nét ở luyện viết. |
| Nhiều trò chỉ N3 / chọn cấp khó hơn hồ sơ | Kho kanji: N5=79, N4=166, N3=367. Kho từ riêng lẻ: N5=0, N4=0, N3=367. N5/N4 có nhiều ví dụ là **câu**, không đủ điều kiện làm một từ trong trò chơi. Expo mặc định N3; web chọn cấp có dữ liệu đầu tiên, có thể khó hơn hồ sơ. Daily challenge cũng tìm trong mọi cấp. | Quy tắc chung chỉ cho trình độ hiện tại hoặc dễ hơn; kiểm tra cả URL, màn hình chọn và lúc bắt đầu. Daily challenge dùng cùng giới hạn. Thiếu dữ liệu thì báo rõ, không đổi nhãn từ N3 thành N5/N4. |

## Cơ chế tra và tương thích

- `GET /kanji/list` giữ các tham số cũ; thêm `search_mode=all|reading|meaning`, `stroke_count=1..50`, `component` một ký tự. Các bộ lọc áp dụng đồng thời trước phân trang. Nghĩa Việt có thể tìm không dấu; cách đọc hiragana và katakana quy về cùng dạng.
- `GET /kanji/lookup-filters` lấy thành phần thật từ `kvg:element`/`kvg:original` trong SVG cục bộ. Giao diện nói rõ đây là **thành phần KanjiVG**, chưa phải bộ 214 bộ thủ đã biên tập. Giữ thông tin nguồn/giấy phép KanjiVG CC BY-SA 3.0.
- Request nhận dạng cũ tiếp tục vào nhánh cũ. Chỉ request mới có `lookup_mode=true` dùng bộ so khớp tra cứu; `expected_strokes` là bộ lọc tường minh, số nét quan sát từ bản vẽ chỉ là tín hiệu mềm. `jlpt_level` lọc ứng viên trong nhánh mới. Không sử dụng chữ đích để gợi ý đáp án tra cứu.
- Chuẩn hóa toàn bộ các nét, tạo hình bóng 64×64 để lấy danh sách ngắn, hợp với ứng viên CNN; ghép các nét bằng Hungarian với khoảng cách lấy min giữa hai chiều. Trọng số hiện tại: CNN 15%, hình học 55%, hình bóng 25%, số nét 5%. Chi phí nét thừa/thiếu không làm áp đặt thứ tự viết. Không thay bộ chấm luyện viết.
- Trả tối đa 8 ứng viên, có `score_kind=ranking`, `model_confidence`, `geometry_score`; không gọi điểm xếp hạng là xác suất. Có thể tìm theo mẫu nét khi CNN không sẵn sàng. Nhánh tra mới không lưu bản vẽ thành mẫu huấn luyện.
- Web và Expo đều có giới hạn thời gian request nhận dạng 20 giây; hủy khi rời màn hình hoặc đổi bộ lọc để tránh hiển thị kết quả cũ. Bộ lọc/nhãn mới dùng namespace `common.kanjiSearch` vi/en dùng chung, theme hiện có. Expo giới hạn số nút thành phần hiển thị mỗi lần để tránh dựng hàng trăm nút cùng lúc.
- Mô hình và mẫu hiện tại chỉ bao phủ N5–N3. Tra N2/N1 chưa có dữ liệu, không được coi danh sách rỗng là bằng chứng chữ không tồn tại.

## Đo trước và sau

Lệnh, chạy từ `backend`:

```powershell
venv/Scripts/python.exe scripts/evaluate_kanji_lookup.py --output ../tmp/kanji-e-evaluation.json
```

Seed 20261205; 20 chữ mỗi cấp, mỗi chữ có 2 biến thể: dịch chuyển/thay tỷ lệ và đảo thứ tự/chiều nét kèm nhiễu ±2 px. Tổng 120 hình. Cùng một kết quả CNN thật được dùng cho cách xếp hạng cũ và mới; không cung cấp chữ đích hay bộ lọc cấp/số nét. Checkpoint hiện có 612 lớp, không huấn luyện lại.

| Cấp | Số mẫu | Đứng đầu trước | Đứng đầu sau | Trong 5 ứng viên trước/sau |
|---|---:|---:|---:|---:|
| N5 | 40 | 100% | 100% | 100% / 100% |
| N4 | 40 | 90% | 100% | 100% / 100% |
| N3 | 40 | 90% | 100% | 100% / 100% |

**Đây là mẫu tổng hợp từ KanjiVG, cũng là nguồn mẫu của bộ so khớp. Không phải tập chữ viết tay người thật độc lập và không được dùng để công bố độ chính xác thực tế.** Kết quả chứng minh tính ổn định với các phép biến đổi đã kiểm tra; chưa đo được chữ viết tự nhiên, nét nối/tách và các kiểu viết khác nhau. Bốn mẫu có nhãn sửa trong kho hiện có không đủ phân tầng cấp độ, chưa xác minh xuất xứ/độc lập, nên không dùng để suy rộng độ chính xác. Không hứa nhận đúng mọi chữ.

Kết quả từng mẫu ở `tmp/kanji-e-evaluation.json`; script không ghi dữ liệu huấn luyện.

## Số mục hợp lệ của từng minigame

Chạy `npm.cmd run test:minigames` trong `frontend`, sau đó từ gốc:

```powershell
node scripts/audit_minigame_levels.mjs tmp/kanji-e-game-counts.json
```

Đây là số mục **qua điều kiện của chính trò chơi**, mức `normal`, trả lời bằng cách đọc, hiragana; không phải số dòng thô của từ điển. Mức khó/chế độ trả lời khác có thể có số khác. Ngưỡng cơ bản là 12; các trò còn kiểm tra đáp án phân biệt được và khả năng tạo lượt chơi. Số trước/sau giữ nguyên vì không thêm hay đổi nhãn dữ liệu.

| Trò | N5 | N4 | N3 | N2 | N1 |
|---|---:|---:|---:|---:|---:|
| falling | 79 | 166 | 366 | 0 | 0 |
| shiritori | 0 | 0 | 367 | 0 | 0 |
| cipher | 0 | 0 | 367 | 0 | 0 |
| memory | 0 | 0 | 367 | 0 | 0 |
| battle | 0 | 0 | 362 | 0 | 0 |
| workshop | 0 | 0 | 97 | 0 | 0 |
| wordsearch | 0 | 0 | 339 | 0 | 0 |
| ninja | 0 | 0 | 367 | 0 | 0 |
| missing | 78 | 160 | 341 | 0 | 0 |

Ví dụ `missing` phải còn nét để xem sau khi ẩn một nét và chỉ lấy chữ trong giới hạn số nét của độ khó; `workshop` cần từ ghép với các chữ cùng cấp; `falling` cần đáp án cách đọc hợp lệ. Vì vậy số mục hợp lệ có thể thấp hơn kho thô.

Người N5 chỉ được chọn N5; N4 được chọn N5/N4; N3 được chọn N5/N4/N3. N2/N1 được chọn các cấp dễ hơn có dữ liệu; không mở trò thiếu dữ liệu chỉ để đủ danh sách cấp. Giao diện báo thiếu và gợi ý bổ sung bộ từ đã kiểm duyệt gồm từ, cách đọc, nghĩa, cấp thật. Trước mắt người N5/N4 có thể chơi falling/missing và các phần luyện kanji; bảy trò cần từ vẫn chưa có dữ liệu hai cấp này.

## Kiểm tra đã chạy

- Backend: lượt hồi quy **124 passed, 2 subtests passed**, gồm tra cứu, CNN, dữ liệu từ điển, triển khai mô hình, luyện viết, quy tắc chấm và thẻ kanji. Sau khi thêm kiểm thử HTTP: **8/8** kiểm thử tra cứu/API đạt. Các cảnh báo Pydantic/SQLAlchemy có sẵn; lượt hồi quy cũng báo không ghi được cache pytest, không phải test thất bại.
- Shared engine: **81/81** kiểm thử đạt, gồm giới hạn cấp độ, URL khó hơn, thiếu kho N5/N4 và daily challenge trong 28 ngày ở từng cấp. Không sửa bộ chọn từ/câu để trộn dữ liệu sai cấp.
- Web: `tsc --noEmit`, ESLint trên các file sản phẩm E, `i18n:check` đạt; `gameHub.test.mjs` đạt. Build đạt sau khi chạy lại ngoài sandbox vì lỗi EPERM ở thư mục `dist/archviz`; còn cảnh báo kích thước bundle/Browserslist cũ.
- `npm run lint` toàn web chưa sạch: `EtiquetteAudio.ts` có khối catch rỗng; `InterviewRoom3D.tsx` có dấu chấm phẩy thừa; cảnh báo export ở `KanjiLookupScope.tsx` và dependency hook ở `Placement.tsx`. Không sửa lan các chức năng này. `i18n:lint` toàn web còn in các literal cũ ngoài phạm vi E; kiểm tra khóa dịch vi/en mới đạt.
- Expo: **188/188** kiểm thử đạt, `tsc --noEmit`, lint và i18n check đạt. Có kiểm thử tương tác bộ lọc, giới hạn 1..50, kết hợp cách đọc/thành phần và tương thích chữ ký API cũ/mới.
- Chrome thật, dữ liệu fixture và tài khoản thử, không gọi tài khoản thật: 1440/768/390/320 px, sáng/tối không tràn ngang; gửi đúng chế độ tìm, số nét/thành phần; vẽ qua sự kiện đầu vào trình duyệt; không gửi chữ đích, không tự chọn ứng viên; mở đúng thẻ chú thích; URL N3 bị giới hạn về N5 với hồ sơ N5; nhãn tiếng Anh hiển thị. Kết quả và ảnh ở `tmp/kanji-e-ui-review/`, runner `frontend/tests/kanji-e-browser.mjs`.
- **Chưa kiểm tra thủ công trên Android/iPhone thật hoặc emulator**: môi trường không có thiết bị/trình giả lập. Kiểm thử Expo/PNG/renderer không thay thế bước này. Cần kiểm tra nét chạm, xoay màn hình, bàn phím, cuộn danh sách thành phần, thẻ chi tiết và bộ chọn cấp trên cả hai nền tảng trước khi nộp.

## File thay đổi trong phần E

Các file dưới đây là phạm vi E; một số file đã có thay đổi từ A–D và được sửa nối tiếp, không ghi đè công việc cũ.

- Backend: `app/api/kanji.py`, `app/models/schemas.py`, `app/services/kanji_dictionary_service.py`, `app/services/kanji_recognition_service.py`; mới `app/services/kanji_lookup.py`, `app/services/kanji_lookup_recognition.py`, `scripts/evaluate_kanji_lookup.py`, `tests/test_kanji_lookup.py`.
- Dùng chung: `shared-games/index.ts`, `shared-games/progression.ts`; mới `shared-games/level-policy.ts`, `shared-games/tests/level-policy.test.mjs`, `scripts/audit_minigame_levels.mjs`.
- Web: `src/pages/Kanji.jsx`, `src/components/gameHub/LevelSelectModal.tsx`, `src/components/minigames/GameFrame.tsx`, `src/services/api.ts`, `src/i18n/locales/vi/common.json`, `src/i18n/locales/en/common.json`, `tests/gameHub.test.mjs`; mới `src/components/kanji/UnknownKanjiLookup.jsx`, `tests/kanji-e-browser.mjs`, `tests/fixtures/kanji-e-review.html`, `tests/fixtures/kanji-e-data.json` (dữ liệu từ điển/mẫu KanjiVG dùng kiểm tra giao diện, không phải dữ liệu người dùng).
- **Expo có thay đổi**: `src/api/phase3.ts`, `src/api/kanjiWriting.ts`, `src/screens/KanjiScreen.tsx`, `src/screens/KanjiWritingScreen.tsx`, `src/screens/MiniGameScreen.tsx`, `src/screens/MiniGamesScreen.tsx`, `tests/minigames-catalog.test.ts`; mới `src/components/KanjiLookupFilters.tsx`, `tests/kanji-lookup.test.ts`.
- Báo cáo: `docs/BAO_CAO_KANJI_MINIGAME_E.md`. Các script hỗ trợ thử trong `tmp/` là hiện vật cục bộ, không thuộc tính năng sản phẩm.

## Phần chưa hoàn tất và quyết định cần chốt

1. Chưa có kho từ hợp lệ N5/N4 cho bảy trò phụ thuộc từ vựng. Cần chốt nguồn có giấy phép, người kiểm duyệt và cấp độ trước khi nhập; không tạo dữ liệu giả hoặc đổi nhãn N3 để che số thiếu.
2. Chưa có số đo đáng tin cậy trên chữ viết tay người thật theo cấp độ. Cần một tập có nhãn được kiểm duyệt, nhiều người viết, không trùng dữ liệu huấn luyện/mẫu tham chiếu, kèm đồng ý sử dụng; đo top-1/top-5 và lỗi nét nối/tách trên tập đó. Không tự thu thập thêm mẫu người dùng.
3. Cần bố trí Android và iPhone để hoàn tất kiểm tra thiết bị thật. Không có trở ngại kỹ thuật nào khác đang được che bằng trạng thái “đã đạt”.

## Giải thích ngắn khi bảo vệ

Tra chữ khác luyện viết: người tra chỉ có hình dạng hoặc thông tin rời rạc, nên hệ thống trả nhiều ứng viên và để người học kiểm tra nghĩa/cách đọc. Hệ thống kết hợp CNN với hình học nét để giảm phụ thuộc vị trí, kích thước và thứ tự viết, nhưng điểm xếp hạng không khẳng định chữ đúng. Minigame dùng đúng kho dữ liệu của cấp được chọn và chỉ cho cấp hiện tại trở xuống; thiếu dữ liệu được báo công khai thay vì âm thầm tăng độ khó. Kết quả trên mẫu tổng hợp được tách rõ khỏi độ chính xác chữ viết tay thật chưa đo được.
