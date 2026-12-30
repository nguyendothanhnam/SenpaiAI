# Test chức năng trên web — theo từng tính năng của mobile

Mục đích: xác nhận **web chạy đúng từng chức năng mà bản mobile cũng có**, làm chuẩn đối chiếu trước khi test Android/iPhone. Làm **từng mục một, theo thứ tự**; mục sau dựa trên dữ liệu mục trước. Không sang mục tiếp theo khi mục hiện tại còn dòng lỗi chưa ghi nhận.

## Cách làm cho mỗi mục

1. Mở trang bằng `http://localhost:3000` + đường dẫn ghi ở đầu mục.
2. Mở DevTools (F12) → tab **Network** (lọc `Fetch/XHR`) và tab **Console**.
3. Làm lần lượt từng dòng. Với mỗi thao tác, nhìn Network: các yêu cầu `/api/...` phải có mã 2xx (trừ dòng cố ý thử lỗi). Console không có lỗi đỏ mới.
4. Tick cột **Đạt**. Nếu sai, ghi lại: ID dòng, bước làm, kết quả thực tế, mã HTTP và đường dẫn API lỗi (không chép token).
5. Dùng **tài khoản thử mới** cho cả lượt; dùng tài khoản thứ hai chỉ ở các dòng nói rõ.

Cột "Tương ứng mobile" là dòng cùng chức năng trong `mobile/docs/TEST_FLOW.md` (Giai đoạn C). Sau này làm trên điện thoại, kết quả web ở đây là mốc để so sánh.

## Chuẩn bị (làm một lần)

- Backend chạy, `http://localhost:8000/health` trả về `healthy`; Ollama bật nếu cần các dòng AI.
- `cd frontend && npm.cmd run dev` rồi mở `http://localhost:3000`.
- Chạy được: `npm.cmd run i18n:check` (đạt) và `npm.cmd run test:minigames` (78/78 đạt).
- `npm.cmd run lint` hiện **chưa đạt** vì 2 lỗi và 3 cảnh báo có sẵn ở các tệp ngoài phạm vi các chức năng trên (xem phần cuối).

## 1. Đăng ký, đăng nhập, ngôn ngữ

Trang: `/login`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W1.1 | Đăng ký với email sai định dạng, mật khẩu xác nhận không khớp | Báo lỗi ngay tại ô nhập | C2 | ☐ |
| W1.2 | Đăng ký tài khoản thử hợp lệ | Tạo thành công và vào được app | C2 | ☐ |
| W1.3 | Đăng ký lại cùng email hoặc username | Báo lỗi trùng | C2 | ☐ |
| W1.4 | Đăng xuất rồi đăng nhập sai mật khẩu | Báo sai thông tin | C2 | ☐ |
| W1.5 | Đăng nhập đúng, tải lại trang (F5) | Vẫn đăng nhập | C2 | ☐ |
| W1.6 | Đổi ngôn ngữ vi ↔ en | Toàn bộ nhãn đổi theo; tải lại vẫn giữ | C2 | ☐ |

## 2. Kiểm tra trình độ JLPT

Trang: `/placement`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W2.1 | Sau khi đăng ký, xem lời mời kiểm tra rồi bỏ qua | Vào app bình thường | C3 | ☐ |
| W2.2 | Vào Hồ sơ, thử sửa cấp hiện tại khi chưa làm bài | Bị chặn, có thông báo | C3 | ☐ |
| W2.3 | Mở `/placement`, xem giới thiệu và tình trạng các kỹ năng | Hiện cấp có đủ dữ liệu, thời lượng 30 phút | C3 | ☐ |
| W2.4 | Làm chế độ adaptive, có câu đọc đoạn văn và câu nghe | Từng câu hiện đúng; audio phát được | C3 | ☐ |
| W2.5 | Thoát giữa chừng rồi vào lại | Tiếp tục đúng câu đang làm | C3 | ☐ |
| W2.6 | Nộp bài, xem kết quả | Có cấp ước lượng và điểm theo kỹ năng; không lộ đáp án | C3 | ☐ |
| W2.7 | Xác nhận kết quả | Hồ sơ cập nhật cấp mới | C3 | ☐ |
| W2.8 | Xem lịch sử các lần làm | Có danh sách, tối đa 20 bản ghi | C3 | ☐ |

## 3. Hằng ngày

Trang: `/daily`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W3.1 | Mở trang lần đầu trong ngày | Có ngày, điểm, chuỗi, tiến độ, nút bắt đầu | C4 | ☐ |
| W3.2 | Làm mọi dạng câu (trắc nghiệm, đúng/sai, sắp xếp, chia động từ, flashcard) | Mỗi câu có phản hồi và giải thích | C4 | ☐ |
| W3.3 | Thoát giữa chừng rồi quay lại | Tiếp tục đúng câu chưa làm | C4 | ☐ |
| W3.4 | Hoàn thành toàn bộ | Nhận điểm và chuỗi; Hồ sơ cập nhật | C4 | ☐ |
| W3.5 | Quay lại sau khi hoàn thành | Hiện đã hoàn thành, không nhận thưởng lần hai | C4 | ☐ |

## 4. Thư viện

Trang: `/library`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W4.1 | Mở trang, xem danh sách, thống kê, bộ lọc | Hiển thị đúng | C5 | ☐ |
| W4.2 | Tìm một từ tiếng Nhật và một từ tiếng Việt | Có kết quả liên quan | C5 | ☐ |
| W4.3 | Mở tài liệu hệ thống | Xem được, không có nút sửa/xóa | C5 | ☐ |
| W4.4 | Tạo tài liệu mới bằng nhập tay | Lưu thành công, có quyền sửa/xóa | C5 | ☐ |
| W4.5 | Tạo tài liệu từ URL | Lấy được tiêu đề/nội dung, chỉnh được trước khi lưu | C5 | ☐ |
| W4.6 | Sửa rồi xóa tài liệu của mình | Cả hai đều thành công | C5 | ☐ |
| W4.7 | Đăng nhập tài khoản thứ hai | Không thấy tài liệu riêng của tài khoản đầu | C5 | ☐ |

## 5. Ngữ pháp

Trang: `/grammar`, `/grammar/practice`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W5.1 | Phân tích một câu tiếng Nhật (cần Ollama) | Có cấp JLPT và các mẫu ngữ pháp | C6 | ☐ |
| W5.2 | Luyện tập: chọn N5, loại câu, số câu, chế độ ngân hàng | Tạo phiên thành công | C6 | ☐ |
| W5.3 | Làm đủ 4 dạng: điền chỗ trống, sắp xếp, đúng/sai, chia động từ | Có phản hồi và giải thích | C6 | ☐ |
| W5.4 | Kết thúc phiên | Tổng/đúng/sai khớp | C6 | ☐ |
| W5.5 | Làm lại các câu sai | Chỉ gồm câu đã sai | C6 | ☐ |
| W5.6 | Chọn chế độ AI/mixed khi Ollama tắt | Báo lỗi rõ, có đường lui về ngân hàng | C6 | ☐ |

## 6. Kanji

Trang: `/kanji`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W6.1 | Chọn cấp N5, N4, N3 | Danh sách chữ, nghĩa, số nét | C7 | ☐ |
| W6.2 | Tìm theo chữ, nghĩa, âm đọc | Kết quả đúng | C7 | ☐ |
| W6.3 | Mở chi tiết một chữ | Nghĩa, On/Kun, ví dụ, thứ tự nét | C7 | ☐ |
| W6.4 | Làm quiz kanji các dạng | Chấm đúng, kết quả hợp lý | C7 | ☐ |
| W6.5 | Viết tay một chữ N5 đúng nét | Nhận dạng ra đúng chữ ở kết quả đầu | C7 | ☐ |
| W6.6 | Viết tay chữ N4/N3, vẽ nguệch ngoạc, để trống | N4/N3 ra kết quả hợp lý hoặc cảnh báo độ tin cậy thấp; không lỗi | C7 | ☐ |

## 7. Quiz và Flashcard

Trang: `/quiz`, `/flashcard`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W7.1 | Tạo bộ quiz thủ công rồi làm bài | Chấm đúng | C8 | ☐ |
| W7.2 | Nhập quiz từ `mobile/docs/samples/study/quiz-valid.xlsx` | Có 2 câu | C8 | ☐ |
| W7.3 | Nhập `quiz-invalid-rows.xlsx` và `quiz-missing-columns.xlsx` | Báo lỗi theo dòng / thiếu cột | C8 | ☐ |
| W7.4 | Nhập `flashcard-valid.xlsx` | Có 2 thẻ | C8 | ☐ |
| W7.5 | Tạo bộ flashcard, thêm thẻ, gắn sao, nhân bản, xóa | Mọi thao tác phản ánh đúng | C8 | ☐ |
| W7.6 | Học bằng lật thẻ, rồi chế độ học/kiểm tra, xem thống kê | Tiến độ và thống kê cập nhật | C8 | ☐ |

## 8. Minigame

Trang: `/games`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W8.1 | Mở trang trò chơi, đọc hướng dẫn từng trò | Có hướng dẫn, chọn cấp/độ khó | C9 | ☐ |
| W8.2 | Chơi trọn một ván mỗi trò: Kanji rơi, Shiritori, Mật mã Kana, Chuỗi nhớ Kana | Có điểm và kết quả cuối | C9 | ☐ |
| W8.3 | Chơi 5 trò đợt 2: Nối từ đánh quái, Xưởng ghép từ, Tìm từ ẩn, Ninja chém từ, Kanji mất nét | Chạy hết một ván, không lỗi | C9 | ☐ |
| W8.4 | Tạm dừng giữa ván | Đồng hồ và thao tác dừng hẳn | C9 | ☐ |
| W8.5 | Tải lại trang rồi xem điểm cao nhất | Điểm lưu đúng theo tài khoản | C9 | ☐ |

## 9. Trò chuyện

Trang: `/chat`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W9.1 | Tạo hội thoại mới, gửi "こんにちは" | Có trả lời, hội thoại xuất hiện trong danh sách | C10 | ☐ |
| W9.2 | Hỏi một câu ngữ pháp hoặc từ điển (cần Ollama) | Có trả lời kèm thẻ phân tích/nguồn | C10 | ☐ |
| W9.3 | Đổi tên, ghim, tìm kiếm hội thoại | Kết quả đúng | C10 | ☐ |
| W9.4 | Tạo thư mục, chuyển hội thoại vào, đổi tên thư mục | Hiện đúng | C10 | ☐ |
| W9.5 | Xóa thư mục (giữ hội thoại) và xóa thư mục kèm hội thoại | Hai trường hợp khác nhau đúng như tên | C10 | ☐ |
| W9.6 | Xóa một hội thoại | Biến mất khỏi danh sách | C10 | ☐ |

## 10. Nhắc học

Trang: `/settings/reminders`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W10.1 | Bật nhắc, chọn giờ, ngày, loại nhắc, giờ yên lặng, tối đa mỗi ngày | Lưu thành công | C11 | ☐ |
| W10.2 | Tải lại trang | Cài đặt vẫn đúng | C11 | ☐ |
| W10.3 | Nhập giá trị sai (giờ không hợp lệ, số lần = 0) | Bị từ chối, có thông báo | C11 | ☐ |
| W10.4 | Xem giờ gợi ý và chuông thông báo (nếu có) | Hiển thị đúng; đánh dấu đã đọc được | C11 | ☐ |

## 11. Cửa hàng giao diện

Trang: `/shop`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W11.1 | Mở cửa hàng với tài khoản mới | Classic đang dùng; theme khác khóa, có giá và số dư | C12 | ☐ |
| W11.2 | Thử mua khi không đủ điểm | Bị từ chối, số dư không đổi | C12 | ☐ |
| W11.3 | Kiếm điểm từ Hằng ngày rồi mua một theme | Trừ đúng giá, áp dụng ngay | C12 | ☐ |
| W11.4 | Đăng xuất, đăng nhập lại | Theme giữ theo tài khoản | C12 | ☐ |
| W11.5 | Đổi sáng/tối ở từng theme | Chữ đọc rõ, nền không vỡ | C12 | ☐ |

## 12. Hồ sơ, cài đặt, xuất dữ liệu, reset, xóa tài khoản

Trang: `/profile`, `/settings`

| ID | Thao tác trên web | Kết quả mong đợi | Tương ứng mobile | Đạt |
|---|---|---|:-:|:-:|
| W12.1 | Sửa username, mục tiêu JLPT, mục tiêu học rồi tải lại | Dữ liệu được lưu | C13 | ☐ |
| W12.2 | Xem điểm, chuỗi, lịch gần đây | Khớp với kết quả Hằng ngày | C13 | ☐ |
| W12.3 | Xuất dữ liệu JSON | Đúng dữ liệu tài khoản đang dùng | C13 | ☐ |
| W12.4 | Reset tiến độ (thử Hủy trước) | Hủy giữ nguyên; đồng ý thì xóa chat/phiên ngữ pháp, giữ điểm và nhiệm vụ | C13 | ☐ |
| W12.5 | Xóa tài khoản thử | Về màn đăng nhập; đăng nhập lại bằng tài khoản đó thất bại | C13 | ☐ |

## Chức năng chỉ có ở web (chưa có trên mobile)

Không cần cho việc đối chiếu mobile, test sau nếu cần: bài nghe (`/listening`), phỏng vấn thực tập (`/interview`), bài học ngữ pháp (`/grammar/lessons`), phân tích học tập (`/analytics`).

## Lint của web: các lỗi có sẵn

Kết quả `npm.cmd run lint`:

| Tệp | Dòng | Vấn đề | Loại |
|---|---|---|---|
| `src/components/internship/3d/EtiquetteAudio.ts` | 34 | `no-empty`: khối rỗng | Lỗi |
| `src/components/internship/InterviewRoom3D.tsx` | 150 | `no-extra-semi`: dấu chấm phẩy thừa | Lỗi (sửa được bằng `--fix`) |
| `src/components/kanji/KanjiLookupScope.tsx` | 8 | `react-refresh/only-export-components` | Cảnh báo |
| `src/pages/Placement.tsx` | 82, 100 | `exhaustive-deps` thiếu `attempt`, `run` | Cảnh báo |

Vì script đặt `--max-warnings 0` nên cả cảnh báo cũng làm lint thất bại. Dòng cảnh báo phiên bản TypeScript 5.9.3 (eslint hỗ trợ <5.4) chỉ là thông báo, không phải lỗi.
