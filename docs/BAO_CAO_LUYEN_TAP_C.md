# Sửa lỗi luyện tập, sinh câu và nhiệm vụ ngày

Ngày kiểm tra: 05/12/2026. Sửa trực tiếp trên nhánh `mobile`, tiếp nối A/B; giữ các thay đổi có sẵn. Có ảnh hưởng ứng dụng Expo. Không thêm thư viện.

## Nguyên nhân đã xác minh và cách sửa

| Lỗi | Bằng chứng trong mã / kiểm thử | Bản sửa |
|---|---|---|
| Chọn 5 nhưng chỉ làm 3 | Chi tiết bài học giới hạn ba câu ôn nhanh. Web gửi ba ID đó nhưng đặt `count=5`. Ngoài ra bộ chọn có thể cạn kho sau khi lọc trùng, mẫu, dạng bài hoặc ID. | Ôn nhanh yêu cầu đúng số ID; luyện sai/luyện từ tài liệu không còn ép tối thiểu năm. Phiên thông thường có báo cáo số yêu cầu, số thực tế và nguyên nhân thiếu. Giữ lọc trùng, không nhân bản câu để bù. Test đủ kho trả đúng 1, 5, 50 câu; kho ba câu báo 3/5. |
| AI lỗi / di động gặp 404 | Web và Expo dùng đúng `/api/grammar-practice/sessions`. Backend cũ trả 404 khi không chọn được câu sau sinh; đây có thể là lỗi nghiệp vụ, không chứng minh thiếu route. Gọi Ollama cũ chỉ dành 350 token và không ép schema. Parser loại câu nhưng chỉ đếm tổng. | Sinh theo schema JSON, tăng ngân sách đầu ra theo lô, giới hạn ngữ cảnh và thời gian; kiểm tra độc lập từng câu. Backend tự bổ sung bằng ngân hàng khi AI không đủ/timeout/lỗi. Nếu cả kho trống, trả 404 có mã và báo cáo rõ. Giữ nguyên route cũ. |
| Không biết câu bị loại vì sao | Parser cũ gộp lỗi định dạng, thiếu đáp án, thiếu giải thích vào số đếm. | Mỗi vị trí có mã lý do: trùng, JSON hỏng, sai cấu trúc, sai cấp, sai dạng, thiếu đáp án/giải thích, AI trả thiếu, timeout, dịch vụ chưa sẵn sàng, giới hạn theo giờ hoặc chưa có mẫu. Web/Expo dịch vi/en; không đưa lỗi nội bộ của nhà cung cấp lên giao diện. |
| Thiếu bộ bài đã sinh | Câu AI được lưu nhưng chưa có thực thể bộ bài hay API đọc lại phiên. | Bộ cá nhân có tên, đổi tên, xóa, làm lại và tiếp tục phiên gần nhất chưa kết thúc. Danh sách phân trang. Xóa bộ không phá phiên đang làm. Chủ sở hữu mới đọc/đổi/xóa được. Reset tiến độ giữ bộ bài và xóa liên kết phiên; xóa tài khoản xóa bộ. Xuất dữ liệu cá nhân có bộ bài. |
| Số câu chỉ chọn sẵn | Web chỉ dùng 5/10/20; giới hạn backend không thống nhất giữa các tuyến. | Nhập số nguyên 1–50 và mức nhanh; backend kiểm tra cùng giới hạn cho phiên, sinh thường và sinh từ tài liệu. Expo áp dụng cho ngữ pháp và quiz kanji. |
| Không có câu trước | Màn hình chỉ giữ phản hồi câu hiện tại và xóa khi sang câu tiếp. | Giữ phản hồi đã chấm theo ID; câu trước chỉ xem, đáp án và điểm không đổi. Backend vẫn từ chối chấm lại cùng câu. GET phiên chỉ trả đáp án cho câu đã trả lời; lưu thứ tự câu/lựa chọn và khóa chấm trong metadata để tiếp tục ổn định. Không đổi quy tắc điều hướng của bài kiểm tra xếp lớp. |
| Xem bài học sai chỗ | Giải thích trả `/grammar` và `/kanji?mode=study` không chỉ ra bài/chữ. Expo chưa hiện liên kết này. | Tra bài học bằng `grammar_rule_id`, dẫn `/grammar/lessons/:id`; không có bài thì ẩn liên kết. Kanji truyền đúng chữ và cấp độ, web đọc tham số để mở đúng nội dung. Expo mở bài học tương ứng hoặc màn hình chữ kanji đó; route mới nằm trong vùng yêu cầu đăng nhập. |
| Phân trang ngữ pháp | Web trước đây dùng 6 thẻ hoặc 5 hàng, không nhớ vị trí. Expo hiển thị cả danh sách mẫu. | 10/15/20 mục, mặc định 15. Web nhớ trang, kích thước, bộ lọc theo tài khoản. Expo phân trang danh sách mẫu và nhớ vị trí/kích thước bằng AsyncStorage có sẵn. |
| Nhiệm vụ ngày lệch kanji | Bộ chọn xếp cấp độ trước tỷ lệ loại bài. Bảng từ vựng thật đang rỗng; kho từ của trò chơi chỉ được đưa vào khi có lịch sử sai. | Ưu tiên tỷ lệ dạng bài trước cấp độ trong từng dạng; dùng kho từ sẵn có và bài nghe có âm thanh thật, đã xuất bản, người dùng được phép xem. Không tạo âm thanh/AI trong quá trình chọn nhiệm vụ. Loại thiếu nội dung được phân bổ lại. Tác vụ đã tạo giữ nguyên. |

Đồng thời xác minh và chặn câu AI của tài khoản khác ở bộ chọn ngữ pháp, thống kê mẫu và ứng viên nhiệm vụ ngày. Đọc lại/chấm câu trong phiên cũng kiểm tra nguồn công khai hoặc chủ sở hữu. Kiểm tra trùng khi ghi vẫn tôn trọng ràng buộc duy nhất toàn cục `(question_type,prompt)` hiện có; báo cáo chỉ hiển thị câu người dùng vừa yêu cầu sinh, không lộ nội dung kho của người khác.

Quiz kanji dùng từ điển cũng có báo cáo thiếu câu bổ sung vào API, giữ nguyên `items`/`pairs`; Expo hiển thị số thực có. Không mở rộng các trò chơi dùng bộ cục bộ có cơ chế số lượt riêng.

## Cơ cấu thực tế

Đọc PostgreSQL đang cấu hình bằng SELECT, không tạo nhiệm vụ: 98 câu ngữ pháp công khai (N5: 39, N4: 39, N3: 20); bảng `vocabulary`: **0**; 17 bài nghe có tệp âm thanh tồn tại. Nhiệm vụ đã lưu: **195 kanji + 133 ngữ pháp = 328 mục**, kanji khoảng 59,45%.

Script `backend/scripts/audit_daily_composition.py` chạy mô phỏng chỉ đọc với cùng dữ liệu và seed cố định, không ghi phiên/lịch sử:

| Cấp yêu cầu | Chính sách cũ, kho cũ | Chính sách mới, kho hiện có |
|---|---|---|
| N5, N4, N3, N2, N1 | 6 ngữ pháp, 4 kanji | 4 ngữ pháp, 3 từ vựng, 2 kanji, 1 nghe |

Đây là mô phỏng không có lịch sử phân phối, không phải các nhiệm vụ mới đã ghi vào DB. Kết quả thực tế mỗi người còn phụ thuộc lịch sử và lọc trùng. Kho từ trò chơi hiện chỉ cung cấp ứng viên N3; N5/N4 có thể nhận từ N3. N2/N1 chưa có đủ nội dung đúng cấp. Không đổi nhãn thành cấp yêu cầu: API/giao diện giữ cấp độ thực tế và thông báo dùng cấp khác. Flashcard chưa có ứng viên do bảng từ vựng rỗng.

Trọng số mặc định `grammar:3, kanji:2, vocab:3, flashcard:1, listening:1`; đây là trọng số, không phải cam kết số lượng khi thiếu loại. Cấu hình qua `DAILY_ITEM_WEIGHTS` trong `backend/env.example`; 0 tắt một loại. Nếu tất cả bằng 0, dùng cấu hình cũ để không tạo tác vụ vô nghĩa.

## Kiểm tra đã chạy

- **185 test backend đạt**: sửa lỗi C, luyện ngữ pháp, bộ chọn chung, nhiệm vụ ngày, bài học, giải thích, xuất dữ liệu, tích hợp Ollama giả lập, quyền tài liệu/phiên của A, thư viện B, sinh từ tài liệu, từ điển kanji và thiết lập dữ liệu. SQLite tạm/adapter giả lập cho kiểm thử ghi. Migration `0031` chạy hai lần trên DB tạm, giữ hàng cũ và nhận loại nghe. Client cũ được kiểm tra với bản trình bày bài đọc tương thích, cùng ID và cách chấm.
- **15 test web đạt**: thiết lập số câu, báo cáo từng câu bị loại, bài học/liên kết, quyền thư viện, gợi ý, autofill và làm mới phiên. TypeScript và ESLint phần sửa đạt. Kiểm tra khóa dịch vi/en đạt.
- **186 test Expo đạt** qua `npm run check`, cùng TypeScript, lint và kiểm tra dịch. Test mới xác nhận câu đã chấm/khôi phục không gửi đáp án lần hai, liên kết đúng bài/chữ và đủ khóa lý do.
- Build Vite đạt tại `tmp/practice-c-build-final/`. Lần build mặc định ban đầu lỗi quyền tạo thư mục `frontend/dist/archviz`; đã build thành công vào thư mục tạm được phép ghi. Còn cảnh báo bundle lớn và Browserslist cũ, không thêm gói để xử lý ngoài phạm vi.
- Chrome headless chạy các component web thật với API giả lập: 390/1280 px, sáng/tối, không tràn ngang; nhập 7 câu; quay lại giữ giải thích và không chấm lại; liên kết đúng bài; ba câu ôn nhanh yêu cầu đúng ba; thiếu 3/5 và AI fallback; trang 2 và kích thước trang còn sau điều hướng; tiếng Anh. Sáu nhóm kiểm tra đạt, không lỗi JavaScript. Ảnh và kết quả ở `tmp/practice-ui-review/`; lặp lại bằng `frontend/tests/practice-browser.mjs`, fixture `practice-review.html`, Vite 5194 và Chrome debug 9277 với hồ sơ riêng.
- Thử gọi Ollama thật để sinh **một** câu N5: **timeout**, chưa nhận được câu hợp lệ. Cấu hình thực tế dùng `gemma:2b`; `/api/tags` đọc được mô hình, nhưng cả lệnh tối thiểu “Reply OK” với giới hạn 5 token cũng bị `ReadTimeout` sau 12 giây. Điều này xác nhận dịch vụ suy luận chưa phản hồi trong thời gian thử, chưa đủ bằng chứng để kết luận lỗi phần cứng cụ thể. Không gọi đây là kiểm thử AI thật thành công. Ca fallback, timeout, đầu ra sai và schema đã qua test giả lập. Không ghi câu AI thử vào DB thật.
- `git diff --check` đạt. Rà chữ viết cứng toàn web vẫn báo các file cũ ngoài phạm vi như phỏng vấn, quiz và vài component ngữ pháp cũ; trang/nhãn mới dùng dịch chung. Không tuyên bố toàn bộ web đã sạch chữ viết cứng.

## File sửa trong lượt C

Backend:

- `backend/app/api/grammar_practice.py`, `daily.py`, `kanji.py`, `auth.py`.
- `backend/app/services/exercise_selection.py`, `exercise_catalog.py`, `grammar_practice_service.py`, `ollama_service.py`, `answer_explanations.py`, `daily_task_service.py`, `personal_export.py`.
- Mới: `backend/app/services/grammar_generation.py`, `daily_listening.py`.
- `backend/app/core/config.py`, `backend/app/models/database.py`, `backend/app/data/personal_export_labels.json`, `backend/env.example`; mới `backend/app/data/daily_compatibility_labels.json` (câu dẫn bài đọc vi/en dùng chung cho client cũ).
- Mới: `backend/alembic/versions/0031_grammar_generated_sets.py`, `backend/scripts/audit_daily_composition.py`, `backend/tests/test_practice_repairs.py`.
- Cập nhật fixture/kiểm tra: `backend/tests/test_exercise_selection.py`, `test_daily_task.py`, `test_library_content_generation.py`, `test_data_setup.py`.

Web:

- `frontend/src/pages/GrammarPractice.tsx`, `GrammarLessons.tsx`, `Kanji.jsx`, `DailyChallenge.tsx`, `Library.tsx`; `frontend/src/services/api.ts`.
- `frontend/src/components/grammar/SessionSetup.tsx`; mới `PracticeReport.tsx`, `SavedPracticeSets.tsx` cùng thư mục.
- `frontend/src/components/daily/DailyQuestion.tsx`; mới `DailyAudio.tsx` cùng thư mục.
- `frontend/src/i18n/locales/vi/common.json`, `en/common.json`.
- Mới: `frontend/tests/practiceRepairs.test.mjs`, `practice-browser.mjs`, `fixtures/practice-review.html`; cập nhật harness `libraryPermissions.test.mjs`.

Expo:

- `mobile/app/_layout.tsx`; mới `mobile/app/grammar-lesson/[id].tsx` và `mobile/src/screens/GrammarLessonScreen.tsx`.
- `mobile/src/screens/GrammarScreen.tsx`, `KanjiQuizScreen.tsx`, `DailyScreen.tsx`, `DailyExerciseScreen.tsx`.
- `mobile/src/api/phase2.ts`, `phase2Types.ts`, `types.ts`, `services.ts`.
- `mobile/src/features/phase2/grammarSubmission.ts`; mới `lessonDestination.ts`, `useRememberedPage.ts` cùng thư mục.
- `mobile/src/components/questions/AnswerExplanation.tsx`, `QuestionCard.tsx`; `mobile/src/components/placement/PlacementAudio.tsx`; mới `mobile/src/components/grammar/PracticeSets.tsx`.
- Mới: `mobile/tests/practiceRepairs.test.ts`. Expo dùng trực tiếp khóa dịch chung của web.

## Bàn giao và giới hạn

Migration mới là **0031**, nối **0030**, kiểm tra tồn tại trước khi thêm bảng/cột/check constraint. Không chạy migration trên DB thật trong lượt này. Khi triển khai, áp dụng migration trước backend mới; sau đó cập nhật web và Expo. API cũ giữ đường dẫn và các trường cũ, bổ sung metadata, API bộ bài và đọc phiên. Web/Expo mới gửi `supports_listening=true` để nhận bài nghe. Client cũ không gửi cờ vẫn nhận các loại bài cũ: mục nghe được trình bày thành bài đọc chọn câu từ bản chép lời lưu cùng nhiệm vụ, giữ nguyên ID, đáp án, chấm điểm và thưởng; không tạo nhiệm vụ thứ hai. Không xóa nhiệm vụ đã lưu để ép áp dụng cơ cấu mới.

Chưa kiểm thử thao tác, bàn phím và phát âm thanh trên Android/iPhone thật hoặc emulator: máy không có thiết bị/SDK phù hợp. Chrome kích thước nhỏ không thay thế kiểm thử Expo. Chưa xác nhận sinh AI thành công trên dịch vụ thật; timeout là giới hạn còn lại cần xử lý ở cấu hình mô hình/phần cứng hoặc dịch vụ. Chưa kiểm thử migration `0031` trên PostgreSQL thật; bài nghe được kiểm tra điều kiện tệp và quyền, chưa xác nhận phát âm thanh trên thiết bị thật.

Không có câu hỏi bắt buộc đang chặn bản sửa. Nếu cần demo AI thật, cần quyết định cấu hình mô hình/máy chạy hoặc tăng thời gian chờ; mặc định giữ tổng 45 giây và chuyển ngân hàng để người dùng vẫn luyện được. Việc bổ sung kho N5/N4 và N2/N1 đúng cấp là công việc dữ liệu riêng, không tự seed hay thay dữ liệu hiện có trong lượt sửa lỗi này.
