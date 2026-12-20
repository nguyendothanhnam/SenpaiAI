# Đối chiếu web / mobile — 16/12/2026

Phạm vi: Expo Android/iOS trong mobile/, so với web hiện tại. Không triển khai phỏng vấn theo yêu cầu người dùng. Đối chiếu từ route, API adapter, mã màn hình và bộ kiểm thử; chưa phải xác nhận nghiệm thu trên thiết bị thật.

| Nhóm web | Mobile | Kết quả lượt này |
|---|---|---|
| Đăng nhập, đăng ký, phiên và cài đặt | AuthScreen, SettingsScreen | Kiểm thử hồi quy hiện có |
| Test đầu vào N5–N1 | PlacementScreen | Dùng chung ngân hàng và /placement/levels; không khóa cứng N2/N1 ở client |
| Hằng ngày, xem lại và thưởng | DailyScreen, DailyExerciseScreen | Kiểm thử hồi quy hiện có |
| Chat văn bản, thư mục, lịch sử | ChatList/Conversation/ChatFolders | Kiểm thử hồi quy hiện có |
| Hội thoại giọng nói | voice | Bổ sung chọn tình huống N5–N3, ghi tối đa 55 giây, nhận dạng, sửa bản nhận dạng trước khi gửi, nghe trả lời, góp ý và kết thúc; chuyển tiếp từ lịch sử voice |
| Ngữ pháp, phân tích, bài học, tiến độ | GrammarScreen/GrammarLesson/GrammarProgress | Kiểm thử hồi quy hiện có |
| Kanji, tra cứu, quiz, nhận dạng/luyện viết | Kanji screens | Sửa dò cấp N5–N1; chỉ hiện cấp có dữ liệu |
| Thư viện | Library screens | Thêm tạo bản nháp bài nghe từ tài liệu |
| Luyện nghe | listening, listening/[id] | Bổ sung lọc cấp, tìm kiếm, nguồn, chủ đề, phân trang, audio xác thực, lời thoại, chép chính tả/điền từ/chọn câu nghe được, nộp bài và lịch sử |
| Tạo bài nghe | listening-editor | Từ tài liệu hoặc liên kết video/phụ đề SRT/VTT; duyệt/sửa đoạn Nhật/Việt và mốc thời gian trước khi lưu |
| Lộ trình và tiến độ | learning | Bổ sung tổng quan, mục tiêu tuần, dữ liệu xu hướng, lộ trình cấp, mốc học, chi tiết kỹ năng có phân trang, báo cáo tuần/tháng và điều hướng gợi ý |
| Quiz, Flashcard cục bộ/server, import | Study screens | Kiểm thử hồi quy hiện có |
| Trò chơi, shop, theme, nhắc học/thông báo | Native screens/providers | Kiểm thử hồi quy hiện có |
| Hồ sơ, xuất dữ liệu, reset/xóa tài khoản | Profile/Export/Settings | Kiểm thử hồi quy hiện có |
| Phỏng vấn | Không bổ sung | Loại khỏi phạm vi theo yêu cầu |

## Hành vi và giới hạn

- Chấm điểm nghe trên server bằng ID câu và revision; không tự suy điểm. Lời thoại có thể bật để học; API không trả đáp án bài luyện trước khi nộp.
- Audio tái sử dụng cơ chế tải có token vào cache riêng, xóa khi rời màn hình; dừng khi app vào nền. Bài từ thư viện tạo audio lười; metadata được lấy lại sau khi audio sẵn sàng.
- Video nguồn mở trong ứng dụng/trình duyệt ngoài; chưa có player video nhúng native. Dữ liệu xu hướng trình bày dạng danh sách thay vì biểu đồ tương tác của web. Các khác biệt này chưa thể gọi là giao diện giống hệt web.
- Hội thoại giọng nói chỉ có N5–N3 theo hợp đồng backend hiện tại. Micro chỉ xin quyền khi người dùng bấm ghi âm. Không tự gửi bản nhận dạng. Chặn gửi lại khi trạng thái nhận phản hồi chưa rõ, cho tải lại lịch sử; dừng ghi/đọc khi ra nền và tháo màn hình. Cần Whisper/backend AI và giọng Nhật trên thiết bị cho luồng thành công thực tế.
- Không thêm route/màn hình phỏng vấn. Gợi ý điều hướng không hỗ trợ, bao gồm /interview, bị bỏ qua trên mobile.
- Thêm quyền micro Android/iOS và lời giải thích Việt/Anh. Bản app native cũ cần build/cài lại để nhận quyền này; Expo reload không thay manifest của APK đã cài.

## Kết nối cục bộ

Phát hiện mobile trỏ IP cũ 192.168.1.2, trong khi Wi-Fi hiện tại là 192.168.1.5. Đã cập nhật mobile/.env sang http://192.168.1.5:8000/api và thêm host này vào backend/.env; không thay thông tin xác thực. Backend đã chạy nền trên 0.0.0.0:8000 và kiểm tra /health thành công. Những tệp env là cấu hình cục bộ, không được đưa vào Git.

Cần restart Metro để nhận EXPO_PUBLIC_API_URL mới. Điện thoại phải kết nối được mạng LAN; việc máy tính đọc /health không xác nhận điện thoại qua được firewall. Backend startup còn cảnh báo nhóm dữ liệu vocabulary chưa đủ; đây là dữ liệu nền cần theo dõi, không phải bằng chứng UI mobile hỏng.

## Kiểm chứng

- Trước thay đổi: typecheck/lint/i18n và 202 ca kiểm thử mobile đạt.
- Sau thay đổi: 205 ca đạt; gồm tương tác màn nghe Việt/Anh, gửi đúng ID/revision, hiển thị điểm từ server, ẩn lời thoại mặc định; định tuyến không cho interview/external; quyền micro, chống bấm ghi lặp và dừng khi ra nền.
- TypeScript, ESLint và kiểm tra bản dịch đạt.
- Expo export Android và iOS đã đạt. Đây là bundle validation, không phải APK/IPA cài được hay kiểm thử thiết bị thật.
- Backend health trên IP LAN đã đạt sau sửa kết nối.
- Không có adb/thiết bị kết nối trong môi trường. Chưa chứng nhận thực tế micro/loa, STT/LLM thành công, bàn phím, video ngoài và giao diện trên Android/iPhone cụ thể.

Chạy từ mobile/: npm run check; npm run export:check; npm run backend:check. Khởi động lại Metro bằng npm run start:clean sau khi đổi env. Không phát hành store hoặc tạo bản build cloud trong lượt này.
