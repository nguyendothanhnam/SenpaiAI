# Phòng đấu SenpaiAI

## Kiến trúc và luật

Revision `0043` nối tiếp `0042` và giữ các phòng 8 ký tự đã có. Phòng mới dùng mã 6 ký tự. Cơ sở dữ liệu lưu phòng, người chơi, vòng, bài nộp và kết quả từng người qua mỗi trận. Mỗi tài khoản có một chỗ hoạt động. Màn kết quả giữ chỗ để cả nhóm chơi lại. Rời phòng hoặc đóng phòng giải phóng chỗ.

Máy chủ giữ khóa hàng khi cập nhật phòng hoặc chấm bài. Ảnh chụp chỉ gồm dữ liệu được phép công bố ở phiên bản hiện tại. Khóa đáp án và kết quả đúng sai của vòng đang mở cũng bị ẩn trong bản xuất cá nhân. Thời điểm nhận bài do máy chủ ghi. Mặc định có tối đa 150 ms bù trừ trước khi khóa vòng. Thời gian trên giao diện phục vụ hiển thị.

- **Đua Kanji** dùng từ điển Kanji hiện có và quy tắc bộ sinh Kanji rơi. Các lựa chọn cùng cấp độ, loại các cách đọc khác đã biết của chữ đích. Câu đúng được 50 điểm sàn cộng điểm theo vị trí và thời gian. Câu sai được 0 điểm. Cùng thời điểm thì thứ tự bài nộp trong cơ sở dữ liệu quyết định vị trí.
- **Đua mật mã kana** dùng cách tạo bài thay thế kana và kho từ của trò chơi đơn. Mỗi người được tối đa ba lần thử một vòng. Máy chủ giữ lần đúng đầu tiên để tính điểm và chỉ xác nhận đã nhận bài khi vòng còn mở. Gợi ý từ vựng dùng nghĩa tiếng Việt có sẵn. Các cấp thiếu câu hỏi trả về lỗi có bản dịch.
- **Đấu lượt Shiritori** dùng từ điển trọng tài của chế độ đấu AI, gồm kho từ đi kèm và bảng từ vựng. Hai người thay phiên nhau, tối đa hai lượt cho mỗi cặp vòng đã đặt. Từ sai luật hoặc hết giờ khiến người đang đi thua. Máy chủ chuẩn hóa kana, chữ nhỏ, âm kéo dài, `ん` và biến thể lặp từ bằng luật sẵn có.

Người còn chơi và người thắng theo luật được ưu tiên khi xếp hạng. Các điểm bằng nhau trong cùng nhóm nhận cùng hạng, ví dụ 1, 1, 3. Thời gian trung bình chỉ tính trên câu đúng. Ôn tập dùng các mục sai có nguồn từ điển. Ngày huy hiệu tính theo kết quả trận có câu đúng và có lượt ôn hợp lệ cùng ngày, gộp trùng với ngày chơi đơn. Dữ liệu trận phục vụ thi đấu và học tập. Ví và biên lai thưởng thuộc luồng thưởng hiện có.

## Giao thức và vận hành

- `POST /api/minigames/rooms/actions` nhận `request_id` UUID cho mỗi lệnh và trả biên nhận cùng ảnh chụp có quyền xem. Lệnh gồm `create`, `join`, `ready`, `start`, `answer`, `leave`, `kick`, `close` và `rematch`. Lệnh rời hoặc đóng trả `room: null`. Chủ phòng có thể mời người chơi ra ở sảnh hoặc sau trận.
- `GET /api/minigames/rooms/active` tìm mã phòng hiện tại. `GET /api/minigames/rooms/{code}?since=<version>&wait=8` chờ phiên bản mới hoặc trả lại ảnh chụp khi hết thời gian chờ.
- `WS /api/minigames/rooms/{code}/live` nhận token đăng nhập trong khung văn bản đầu tiên. Máy chủ kiểm tra quyền thành viên và giới hạn số kết nối, rồi gửi toàn bộ ảnh chụp khi phiên bản đổi. Lệnh chơi gửi qua HTTP. Máy khách dùng đồng hồ đơn điệu, bỏ ảnh chụp cũ và tăng khoảng cách thử lại WebSocket khi kết nối lỗi.
- Tác vụ chạy cùng FastAPI chốt các vòng đến hạn và đóng phòng không hoạt động. Người mất kết nối quá ngưỡng được xem là đã rời. Khi chuyển chủ sảnh, ưu tiên người đủ cấp. Nếu người tiếp quản có cấp thấp hơn thì hạ cấp sảnh và yêu cầu xác nhận sẵn sàng lại. Shiritori xử thua khi đối thủ rời giữa trận. Phòng đóng vẫn giữ lịch sử để xuất dữ liệu hoặc xóa theo tài khoản.
- Bộ phát sự kiện, giới hạn kết nối và chống dò mã theo IP nằm trong bộ nhớ của một tiến trình. Nếu chạy nhiều tiến trình, khóa cơ sở dữ liệu vẫn bảo toàn bài nộp và trạng thái. Thông báo qua tiến trình khác đến trong lần kiểm tra kế tiếp, còn hạn mức IP và kết nối tính theo từng tiến trình. Cấu hình hiện tại chạy một worker. Chế độ `--reload` ngắt kết nối khi nạp lại, sau đó máy khách lấy lại trạng thái đã lưu.
- Các biến cấu hình gồm `ROOM_MAX_PLAYERS`, `ROOM_ROUNDS`, `ROOM_ROUND_SECONDS`, `ROOM_DISCONNECT_SECONDS`, `ROOM_IDLE_SECONDS`, `ROOM_GRACE_MS`. Tên và avatar được chụp lúc vào. Ảnh tải lên được thu nhỏ thành WebP 40 px để hiển thị trong phòng.

## Kiểm thử bằng hai tài khoản

### Web và Expo

Trên web, vào **Minigame → Chơi cùng bạn**. Tạo phòng để lấy mã hoặc gửi liên kết mời. Trên Expo, mở **Minigame → Chơi cùng bạn → Nhập mã phòng**. Hai thiết bị đăng nhập bằng hai tài khoản và trỏ tới cùng backend qua `VITE_API_BASE_URL` và `EXPO_PUBLIC_API_URL`, với tiền tố `/api`.

1. Chọn sẵn sàng ở hai thiết bị rồi bắt đầu từ phía chủ phòng. So sánh câu hỏi, đồng hồ và điểm. Trên web, dùng phím **1–4** cho Kanji. Với kana và Shiritori, nhập qua IME tiếng Nhật. Lần nhấn Enter để xác nhận chữ đang ghép chưa được tính là nộp.
2. Thử giới hạn nộp ở trò kana và nhập từ sai ở lượt Shiritori. Trong trận đua, so sánh đáp án khi hết giờ và người đúng đầu tiên ở bảng điểm từng vòng.
3. Chuyển thẻ web hoặc đưa Expo xuống nền rồi trở lại trong ngưỡng giữ chỗ. Để thử HTTP dự phòng, chặn riêng WebSocket Upgrade tại proxy kiểm thử, giữ các yêu cầu GET/POST hoạt động, rồi kiểm tra dòng **Đã kết nối qua cập nhật định kỳ**.
4. Thử web sáng/tối, cửa sổ rộng/hẹp, phím Tab và Giảm chuyển động. So sánh ví trước và sau trận.

Danh sách trong sảnh thể hiện người còn ở phòng. API hiện chưa cung cấp trạng thái kết nối riêng của từng người. Trong lúc công bố ở trò đua, web có thể xác định người đúng đầu tiên từ hai bảng điểm máy chủ của cùng vòng. Nếu thiếu bảng điểm trước khi chốt, xem thứ tự đã xác nhận trong kết quả trận.

### Qua API

Áp dụng Alembic đến revision `0043` trên cơ sở dữ liệu thử nghiệm, rồi mở hai phiên đăng nhập độc lập. Tạo phòng từ màn Minigame hoặc bằng API. Vào cùng mã, chọn sẵn sàng ở cả hai và bắt đầu từ phía chủ phòng.

1. Với Kanji, nộp hai câu đúng ở hai thời điểm và quan sát điểm chỉ hiện khi hết vòng. Nộp lại với cùng `request_id` để kiểm tra chống trùng.
2. Với kana, nhập đáp án vài lần. Quan sát máy chủ chỉ xác nhận đã nhận bài trước hạn và từ chối lần thử thứ tư.
3. Với Shiritori, nối một từ hợp lệ, rồi thử sai âm đầu ở lượt tiếp theo. Kiểm tra kết cục trên bảng kết quả.
4. Tắt WebSocket của một phiên và kiểm tra ảnh chụp qua HTTP. Khởi động lại backend giữa ván và vào lại cùng mã trong ngưỡng mất kết nối. Rời sảnh bằng tài khoản chủ phòng để kiểm tra chuyển chủ.
5. So sánh ví trước và sau trận. Xuất dữ liệu của hai tài khoản để kiểm tra quyền riêng tư và lịch sử cá nhân.
