# Shiritori gõ tự do

## Trọng tài và đối thủ

Từ điển quyết định một từ có hợp lệ hay không. Cùng một từ và trạng thái ván cho cùng một phán quyết, không phụ thuộc vào câu trả lời của mô hình. Đối thủ máy chọn trực tiếp từ chỉ mục từ điển theo âm đầu và cấp đã chọn. API trả cách đọc và nghĩa tiếng Việt hoặc tiếng Anh nếu nguồn có dữ liệu.

Máy chủ chuẩn hóa cách đọc sang hiragana. Chữ nhỏ ở đầu hoặc cuối được quy về chữ thường tương ứng. Với dấu kéo dài `ー` ở cuối, âm nối là nguyên âm của kana ngay trước chuỗi dấu kéo dài, ví dụ `コーヒー → い`. Từ kết thúc bằng `ん` làm bên vừa đánh thua. Hai bên dùng chung tập từ đã đánh theo cách đọc, kể cả từ nhập bằng chữ khác hoặc romaji. Với nhiều cách đọc xuất phát từ cùng một mục từ vựng, mỗi mục chỉ được dùng một lần. Khi cách viết hoặc romaji cho nhiều kết quả, API gửi các mục khớp và yêu cầu xác nhận bằng mã mục từ.

Cấp độ dùng thứ tự N5 đến N1. Chọn một cấp cho phép dùng từ ở cấp đó và các cấp dễ hơn. API chỉ mở các cấp đến trình độ hiện tại trong hồ sơ.

- **Dễ** chọn ngẫu nhiên trong các nước hợp lệ, kể cả nước tự thua do `ん`.
- **Thường** ưu tiên tránh `ん` và xem trước một số nước đáp để tránh tự mắc kẹt.
- **Khó** ưu tiên nước làm đối phương có ít cách đọc hợp lệ để nối tiếp, dùng số lượng lập chỉ mục sẵn và trừ các từ đã đánh.

Đối thủ chịu thua khi không còn từ. Khoảng suy nghĩ 450, 700 hoặc 950 ms tùy độ khó được mô phỏng bằng mốc hiển thị. Máy chủ trả `server_time`, `opens_at` và `deadline_at`. Mỗi lượt có 25 giây kể từ `opens_at`. Hết giờ được chốt khi vào lại ván hoặc gọi thao tác tiếp theo.

## Nguồn từ và độ phủ

Nguồn gồm dữ liệu minigame trong repo và bảng `vocabulary`, kể cả OpenJLPT đã nhập vào bảng này. API `GET /shiritori/catalog` báo số mục riêng ở từng cấp, số mục tích lũy, số cách đọc an toàn theo từng âm đầu và các âm đầu có dưới ba cách nối. Dữ liệu được lập chỉ mục lại sau tối đa năm phút trên mỗi tiến trình.

Đo với dữ liệu đóng gói trong repo, trước khi cộng bảng `vocabulary`

| Cấp | Mục riêng ở cấp | Mục dùng được theo cấp | Âm đầu có dưới 3 cách nối | Âm đầu chưa có cách nối |
| --- | ---: | ---: | ---: | ---: |
| N5 | 74 | 74 | 65 | 47 |
| N4 | 69 | 143 | 55 | 41 |
| N3 | 367 | 510 | 29 | 13 |
| N2 | 0 | 510 | 29 | 13 |
| N1 | 0 | 510 | 29 | 13 |

Gói dữ liệu hiện có thiếu mục riêng cho N2 và N1. Ở hai cấp đó, từ điển vẫn cho phép nối bằng các cấp dễ hơn. Dùng báo cáo API trên môi trường triển khai để biết độ phủ sau khi nhập dữ liệu từ vựng.

Đo lại trên bản sao SQLite chỉ đọc đã nhập OpenJLPT, có 7.811 dòng từ vựng

| Cấp | Mục riêng ở cấp | Mục dùng được theo cấp | Âm đầu có dưới 3 cách nối | Âm đầu chưa có cách nối |
| --- | ---: | ---: | ---: | ---: |
| N5 | 681 | 681 | 24 | 10 |
| N4 | 632 | 1.313 | 17 | 8 |
| N3 | 1.705 | 3.018 | 9 | 6 |
| N2 | 1.778 | 4.796 | 7 | 6 |
| N1 | 3.100 | 7.896 | 6 | 6 |

Lần đo cục bộ lập chỉ mục trong 1,14 giây. 3.847 lượt mô phỏng ở ba độ khó tuân thủ luật. Với 769 lần chọn ở mức khó, phân vị 95 là 1,90 ms.

## Lưu ván, chống nộp trùng và thưởng

Mỗi tài khoản có một ván đang mở. Yêu cầu tạo ván và thao tác dùng UUID `request_id`. Gửi lại UUID với nội dung cũ trả kết quả đã ghi, kèm trạng thái mới nhất. Dùng lại UUID với nội dung khác trả 409. Các thao tác trên ván được khóa theo tài khoản trong giao dịch, kiểm tra số lượt hiện tại và chuỗi từ đã lưu. Máy chủ giới hạn 12 lần tạo ván mỗi giờ, 30 thao tác mỗi phút, 3 gợi ý và 30 lượt người chơi hợp lệ mỗi ván. Cách dùng gợi ý, kể cả sau khi gõ từ chưa có trong từ điển, đều được tính vào giới hạn.

Chế độ có thưởng dẫn qua sổ cái minigame và dùng chung trần ngày. Ván kết thúc theo luật cần ít nhất ba lượt nối bằng từ đã xác thực và tự trả lời. Công thức là 5 xu cộng 2 xu mỗi lượt đủ điều kiện, tính tối đa năm lượt, cộng 0, 1 hoặc 2 xu theo độ khó. Công thức cho tối đa 17 xu, bên trong trần chung 20 xu mỗi lượt chơi. Thoát ván, hết giờ và luyện tập không sinh thưởng. Biên lai được ghi cùng giao dịch kết thúc ván, với khóa khử trùng trong sổ cái. API tính thưởng cũ không nhận điểm cho biên lai Shiritori gõ tự do.

Từ đã xác thực cần ôn được gửi vào danh sách ôn minigame hiện có. Các từ gõ mà chưa có trong từ điển xuất hiện riêng ở `GET /shiritori/review/unknown`, với gợi ý nếu còn lượt. Ván và thao tác được đưa vào xuất dữ liệu cá nhân và xóa khi xóa tài khoản.

## Kiểm tra từ ngoài từ điển trong chế độ luyện tập

`SHIRITORI_ENABLED` bật trò chơi mặc định. `SHIRITORI_PRACTICE_AI_ENABLED` mặc định tắt. Khi bật, API dùng cấu hình Ollama hiện có. Máy chủ chỉ truyền một mục từ đã qua lọc dưới dạng dữ liệu JSON, dùng nhiệt độ 0 và đối chiếu kết quả với schema chặt. Từ được mô hình đề xuất gắn `verified: false`, chỉ dùng lại cho đúng từ, đúng ván và đúng lượt luyện tập đã yêu cầu. Không gán cấp JLPT hoặc đưa từ này vào từ điển.

Thời gian chờ tối đa là 5 giây. Kiểm tra từ giới hạn 6 yêu cầu mỗi tài khoản mỗi giờ, có bộ đệm tối đa 512 kết quả trong 15 phút. Mô hình lỗi tạm tắt kiểm tra 30 giây và ván tiếp tục dùng từ điển.

## Hợp đồng API

Các đường dẫn dưới đây có trên cả `/shiritori` và `/api/shiritori`. Tất cả yêu cầu đăng nhập.

| Gọi | Nội dung |
| --- | --- |
| `GET /catalog` | Trạng thái cấu hình, cấp mở và độ phủ từ điển |
| `POST /matches` | `request_id`, `level`, `difficulty` và `mode` (`rewarded` hoặc `practice`) |
| `GET /matches/active`, `GET /matches/{id}` | Ván đang mở hoặc trạng thái một ván đã lưu |
| `POST /matches/{id}/turns` | `request_id`, `turn`, `word`. Gửi thêm `choice_id` và UUID mới khi xác nhận cách đọc |
| `POST /matches/{id}/hint`, `POST /matches/{id}/check-word` | UUID và lượt. Gửi thêm từ cho yêu cầu kiểm tra |
| `POST /matches/{id}/review`, `POST /matches/{id}/quit` | UUID. Gửi thêm `word_id` cho từ đã hiển thị và cần ôn |
| `GET /matches/{id}/lookup?word=...` | Tra theo cách viết, cách đọc hoặc romaji. Tra từ điển trong luyện tập hoặc sau khi kết thúc ván |
| `GET /review/unknown` | Danh sách từ chưa xác nhận, phân trang bằng `limit` và `before` |

## Web

Mở **Nối từ gõ tự do** trong kho trò chơi. Cài đặt ngay dưới bộ lọc cho phép ẩn thẻ trên trình duyệt theo tài khoản. Màn hình thiết lập hiện đủ N5–N1. Trình độ trên máy chủ quyết định cấp bị khóa. Tùy chọn luyện tập chỉ hiện khi máy chủ báo kiểm tra AI khả dụng.

Ô nhập chờ bộ gõ hoàn thành trước khi gửi. Nhấn Enter để gửi từ, rồi chọn mục từ nếu có nhiều cách đọc. Đồng hồ hiển thị theo mốc của máy chủ. Nếu tải lại trang, ván đang mở được khôi phục. Trong ván có thưởng, ngăn tra cứu tìm trong chuỗi đã hiển thị. Luyện tập và màn hình kết thúc tra trực tiếp trong từ điển.
