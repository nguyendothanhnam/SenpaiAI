# Huy hiệu học tập SenpaiAI

## Kiểm kê trước khi triển khai

| Nơi hiển thị | Những gì đã có |
| --- | --- |
| Web · Arcade và trò chơi | `ArcadeDashboard` hiển thị combo 5/10, lượt hoàn hảo, chuỗi 3/7 ngày và hoàn thành chương. `shared-games/progression.ts` tính các nhãn từ trạng thái cục bộ, dùng cho cả trang trí trò chơi. `GameCard`, `HeroBanner` và `GameFrame` còn có nhãn kỹ năng, nổi bật, kỷ lục và cúp kết quả. Hàng huy hiệu Arcade nay dẫn đến bộ huy hiệu minigame trong hồ sơ. |
| Web · Hồ sơ, điều hướng, lộ trình và nhiệm vụ | `ProfileHeroCard`, `Layout`, `UserMenu`, `Placement` và `PlacementSetup` có nhãn JLPT, bài kiểm tra, vàng hoặc streak. `Analytics` hiển thị các mốc lộ trình và mức sẵn sàng. `DailyChallenge` có cúp hoàn thành, bảng thưởng và thưởng mốc streak. `NotificationBell` hiển thị số mục chưa đọc. |
| Web · Học, thư viện và trò chuyện | `Grammar`, `SessionResult`, `KanjiStudy`, `KanjiLookupDialog`, `UnknownKanjiLookup`, `ListeningLessons`, `ListeningPlayer`, nhóm thành phần nghe và `Flashcards` có nhãn cấp, kiểu bài, nguồn, kết quả, mức thông thạo hoặc đã ôn. `Library`, `DocumentFormModal` và `GrammarLibrarySuggestions` có nhãn loại tài liệu, thẻ, phạm vi, nguồn và độ liên quan. `ChatMessageBubble` gắn nhãn người gửi, JLPT hoặc nguồn. |
| Web · Cửa hàng và thực tập | Cửa hàng giao diện và linh thú có giá, sở hữu, trang bị, cấp và EXP. `InternshipRoleplay`, `InterviewRoom3D`, `NpcStage`, `MangaSpeechBubble` và `FeedbackBubble` có nhãn nhân vật, thẻ nhân viên, vai trò và kết quả phỏng vấn. |
| Expo · Trò chơi, hồ sơ và lộ trình | `MiniGamesScreen` có cấp mở/khóa và cúp kỷ lục. Hồ sơ hiển thị JLPT, vàng và streak. `LearningScreen` hiển thị các mốc lộ trình. `RewardSummary` hiển thị mốc thưởng nhiệm vụ. `NotificationBell` hiển thị số mục chưa đọc. |
| Expo · Học và tiện ích | Thành phần `Badge` trình bày JLPT/đã ôn ở `KanjiScreen` và `KanjiDetailScreen`, loại câu ở `QuestionCard`, cấp/nguồn/trạng thái thẻ ở `StudyLibraryScreen` và `CloudLibrary`, loại/phạm vi/thẻ/độ liên quan ở `DocumentCard` và `LibraryDetailScreen`, giọng nói/JLPT ở `ChatListScreen` và `ConversationScreen`, giá/trang bị/sở hữu ở `ThemeShopScreen`. |
| Backend | `UserGameProfile`, `PointTransaction`, `UserUnlockedItem`, mốc thưởng streak, lộ trình, biên lai minigame và thông báo đã tồn tại. Danh mục avatar có kiểu điều kiện huy hiệu dự phòng. Trước revision `0040`, schema chưa lưu huy hiệu đã đạt, bậc, thời điểm đạt, ghim hoặc trạng thái đã xem. |

## Danh mục và cách tính

Máy chủ quản lý 33 huy hiệu thuộc 11 nhóm. Ba bậc đồng, bạc và vàng tương ứng độ hiếm phổ biến, ít gặp và hiếm. Đây là mức hiếm trong danh mục. Bậc vàng của Trò chuyện chỉ xuất hiện sau khi đạt. Định nghĩa, khóa dịch và biểu tượng nằm trong `backend/app/data/badge_catalog.py`.

| Nhóm | Đồng / bạc / vàng | Dữ liệu được tính |
| --- | --- | --- |
| Chuỗi ngày | 3 / 7 / 30 | Chuỗi tốt nhất từ bản ghi nhiệm vụ hằng ngày đã hoàn thành. |
| Nhiệm vụ | 3 / 15 / 60 | Số nhiệm vụ hằng ngày đã hoàn thành. |
| Ngữ pháp | 5 / 30 / 100 | Câu khác nhau trong ngân hàng hệ thống được máy chủ chấm đúng. |
| Kanji | 5 / 30 / 100 | Mục chữ khác nhau được chấm đúng trong nhiệm vụ đã hoàn thành. |
| Luyện viết | 1 / 8 / 25 | Chữ khác nhau vượt bài kiểm tra viết từ độ khó chuẩn, dựa trên điểm hình học nét của máy chủ. |
| Luyện nghe | 1 / 8 / 15 | Bài nghe hệ thống đã công bố, khác nhau và đạt từ 80%. Bộ seed hiện có 17 bài. |
| Flashcard | 1 / 5 / 15 | Ngày UTC tính theo lúc mở bài kiểm tra, có phiên đã hoàn thành từ 5 thẻ và đạt ít nhất 80%. |
| Minigame | 1 / 5 / 15 | Ngày UTC có biên lai đã kết thúc hợp lệ và lượt ôn Arcade được máy chủ đối chiếu đáp án từ lúc bắt đầu lượt chơi. |
| Trình độ | 1 / 2 / 3 | Ngày UTC xác nhận bài chính thức đủ minh chứng, loại bài mẫu và bài cũ thiếu minh chứng. |
| Thư viện | 2 / 8 / 20 | Tài liệu thư viện chung khác nhau được máy chủ dẫn nguồn trong câu trả lời. |
| Trò chuyện | 3 / 10 / 30 | Ngày UTC nhận câu trả lời có nguồn thư viện chung được máy chủ đối chiếu. |

Hai nhóm Chuỗi ngày và Nhiệm vụ thưởng 2 vàng ở bậc bạc và 4 vàng ở bậc vàng. Trần tổng thưởng huy hiệu là 12 vàng mỗi tài khoản. Điểm và combo minigame do máy khách báo, nút tự đánh dấu đã ôn, phiên flashcard tự báo đúng/sai, lượt mở tài liệu và số tin nhắn thô đều không được dùng để cấp huy hiệu. Huy hiệu minigame ghi nhận việc chơi kết hợp với ôn tập, dựa trên biên lai và đáp án được kiểm tra.

## Cấp, ghim và lưu dữ liệu

Sau khi giao dịch học tập hoàn tất, worker nhận mã người dùng và nhóm cần tính. Huy hiệu, giao dịch vàng và thông báo trong ứng dụng được ghi cùng một giao dịch riêng. Lỗi worker được ghi log. Hàng đợi trong tiến trình có giới hạn, gộp sự kiện của cùng tài khoản và có thể mất khi khởi động lại. Hồ sơ hoặc backfill đối chiếu lại với dữ liệu học đã lưu.

Khóa chính gồm người dùng, mã và bậc. Khóa người dùng trong cơ sở dữ liệu bảo vệ việc cấp đồng thời và ghim. Sổ vàng dùng khóa giao dịch riêng cho mỗi huy hiệu. Mỗi người có thể ghim tối đa ba vị trí. Đặt lại tiến độ giữ huy hiệu đã đạt và số vàng đã cấp. Xóa tài khoản xóa huy hiệu, thông báo và giao dịch vàng tương ứng. Bản xuất JSON và ZIP có ảnh chụp tiến độ lúc đạt, thời điểm xem, vị trí ghim và vàng đã cấp.

Áp dụng migration `0040` trước khi triển khai. Từ thư mục `backend`, chạy `python -m scripts.backfill_badges` để xem số huy hiệu đủ điều kiện. Tùy chọn `--user-id ID` giới hạn theo tài khoản, `--apply` mới ghi dữ liệu và `--notify` tạo thông báo cho đợt tính ngược. Chạy lại giữ nguyên kết quả đã cấp.
