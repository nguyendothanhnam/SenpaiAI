# Phòng đấu SenpaiAI

## Kiến trúc và luật

Revision `0043` nối tiếp `0042` và giữ các phòng 8 ký tự đã có. Phòng mới dùng mã 6 ký tự. Cơ sở dữ liệu lưu phòng, người chơi, vòng, bài nộp và kết quả từng người qua mỗi trận. Mỗi tài khoản có một chỗ hoạt động. Màn kết quả giữ chỗ để cả nhóm chơi lại. Rời phòng hoặc đóng phòng giải phóng chỗ.

Máy chủ giữ khóa hàng khi cập nhật phòng hoặc chấm bài. Ảnh chụp chỉ gồm dữ liệu được phép công bố ở phiên bản hiện tại. Khóa đáp án và kết quả đúng sai của vòng đang mở cũng bị ẩn trong bản xuất cá nhân. Thời điểm nhận bài do máy chủ ghi. Mặc định có tối đa 150 ms bù trừ trước khi khóa vòng. Thời gian trên giao diện phục vụ hiển thị.

- **Đua Kanji** dùng từ điển Kanji hiện có và quy tắc bộ sinh Kanji rơi. Các lựa chọn cùng cấp độ và loại các cách đọc đã biết của chữ đích khỏi nhóm đáp án nhiễu. Câu đúng có điểm cơ sở từ 50 đến 150 theo phần thời gian còn lại. Câu sai được 0 điểm.
- **Đua mật mã kana** dùng kho từ, dải độ dài và phép thế kana của trò chơi đơn. Phòng dùng độ khó thường và số vòng đã chơi để chọn dải độ dài tiếp theo. Điểm cơ sở là 40 lần số ký tự kana, trừ 25 cho mỗi lần xin gợi ý, với sàn 10 điểm. Kana cho sẵn trên đề không bị tính là gợi ý người chơi yêu cầu. Mỗi người được tối đa ba lần thử một vòng. Máy chủ giữ lần đúng đầu tiên để tính điểm và chỉ xác nhận đã nhận bài khi vòng còn mở. Gợi ý từ vựng dùng nghĩa tiếng Việt có sẵn. Các cấp thiếu câu hỏi trả về lỗi có bản dịch.
- **Đấu lượt Shiritori** dùng từ điển trọng tài của chế độ đấu AI, gồm kho từ đi kèm và bảng từ vựng. Hai người thay phiên nhau, tối đa hai lượt cho mỗi cặp vòng đã đặt. Từ sai luật hoặc hết giờ khiến người đang đi thua. Máy chủ chuẩn hóa kana, chữ nhỏ, âm kéo dài, `ん` và biến thể lặp từ. Từ hợp lệ được 100 điểm cộng 10 điểm cho mỗi lượt đúng trước đó của người chơi trong trận, phần cộng tối đa 200 điểm.

Ở đua Kanji và đua mật mã kana, điểm cơ sở dùng công thức chơi đơn. Thưởng thứ tự nộp đúng là 55, 40, 25, 10 rồi 0 điểm. Nếu có cùng thời điểm nhận, thứ tự bài nộp trong cơ sở dữ liệu quyết định vị trí. Phòng đã được tạo trước thay đổi này giữ công thức điểm cũ. Phòng mới dùng công thức mới ngay khi tạo, kể cả khi chơi lại trong cùng phòng.

### Đợt 2, Phần A

| Trò | Luật phòng đấu và điểm |
| --- | --- |
| Đấu trí nhớ | Tối đa 6 người. Chuỗi bắt đầu từ 2 kana và nối thêm 1 kana mỗi vòng. Chọn hiragana hoặc katakana. Thời gian hiển thị bằng độ dài chuỗi nhân thời gian mỗi kana theo cấp và độ khó của bản chơi đơn. Mỗi người nộp cả chuỗi một lần. Đúng được `10 × độ dài²` và đi tiếp. Người sai hoặc hết giờ vẫn có thể xem trận. Trận dừng sau vòng có tối đa một người trụ lại hoặc sau vòng cuối. Khi bằng điểm, ưu tiên người nộp ở vòng xa hơn rồi đến thời gian nộp sớm hơn ở vòng đó. Cùng thời điểm nhận thì đồng hạng. |
| Đua kanji mất nét | Tối đa 8 người. Mỗi vòng có một chữ đúng cấp và bốn phương án nét. Máy chủ lọc nét giống nhau theo cùng ngưỡng hình học của bản chơi đơn, giấu tên chữ, số thứ tự nét và chỉ số đáp án đến khi chốt vòng. Mỗi người chọn một lần. Câu đúng nhận `max(30, 200 − floor(ms / 80))`, với `ms` đo từ lúc vòng mở đến lúc máy chủ nhận bài. |
| Đua ghép từ | Tối đa 8 người. Máy chủ gửi nghĩa tiếng Việt và các thẻ kanji cùng cấp. Theo luật chơi đơn, chỉ từ mục tiêu trong kho từ được tính đúng, kể cả khi có từ khác cùng nghĩa. Các thẻ trùng chữ vẫn có vị trí riêng. Mỗi người được thử tối đa ba lần, tính điểm theo lần đúng đầu tiên. Điểm là `max(60, 60 × độ dài − 15 × vị trí)`, vị trí bắt đầu từ 0. Nếu hai lần ghép đúng có cùng thời điểm nhận, thứ tự xử lý dưới khóa phòng phân định. Công thức khám phá nằm trong thống kê cá nhân và được xuất, xóa cùng bài nộp. |

Ba trò dùng các trường mới trên cùng endpoint, WebSocket và ảnh chụp phiên bản. Giới hạn vòng, thời gian, số người và độ khó ở `shared-games/room-phase-a.json`. Cửa sổ nộp đóng đúng giờ máy chủ. Trí nhớ chỉ có trường `sequence` trong pha `showing` và chỉ gửi cho người còn thi. Kết quả vòng công bố đáp án sau hạn. Mỗi lệnh dùng lại khóa phòng, hạn mức tài khoản và biên nhận UUID.

| Cấp | Chữ có nét | Đủ dải số nét ở Dễ / Thường / Khó | Từ ghép đủ điều kiện |
| --- | ---: | ---: | ---: |
| N5 | 79 | 64 / 78 / 34 | 38 |
| N4 | 166 | 84 / 160 / 133 | 25 |
| N3 | 367 | 141 / 341 / 331 | 97 |
| N2, N1 | 0 | 0 / 0 / 0 | 0 |

Máy chủ kiểm tra thêm khả năng tạo đủ đề có phương án nhiễu hợp lệ khi mở phòng nét thiếu. Phòng thiếu dữ liệu báo `level_unavailable`. Python và TypeScript dùng chung `backend/tests/fixtures/room_phase_a_cases.json` để đối chiếu bảng chữ, thời gian, hình học, luật và điểm. Hình nét trong phương án và chuỗi trong pha hiển thị đều có thể được ghi lại hoặc đối chiếu với kho công khai. Độ trễ mạng cũng có thể ảnh hưởng thứ tự đến máy chủ. Điểm đối kháng chỉ dùng để xếp hạng, không thưởng vàng hoặc điểm ví.

### Đợt 2, Phần B

- **Săn từ** dùng một vòng chung, tối đa 8 người. Lưới Dễ, Thường và Khó lần lượt có kích thước 8×8, 9×9 và 10×10 với 4, 5 và 6 từ. Đề có từ theo hàng, cột và đường chéo. Độ khó Khó cho phép đặt và chọn ngược chiều. Máy khách gửi từng ô trên đoạn đã chọn. Máy chủ kiểm tra đường thẳng, liền ô và đúng với vị trí từ đang giữ riêng. Một giao dịch giữ khóa phòng chốt người chiếm từ. Ảnh chụp chỉ cập nhật gợi ý đã tìm thấy và người tìm. Mỗi kana đúng được 30 điểm. Mỗi người được tối đa bốn lần chọn sai trong tám giây. Vòng dừng khi hết từ hoặc hết giờ.
- **Đấu quái** dùng một vòng chung, tối đa 6 người và 150 máu mỗi người. Bảng có 3–5 cặp từ và nghĩa tùy độ khó, với mã lựa chọn độc lập. Máy chủ bỏ cặp đã ghép đúng và bổ sung hai cặp cùng lúc khi có hai chỗ trống, từ kho chưa dùng, để việc thêm cặp không tự làm lộ liên kết. Duy trì chuỗi nếu hai lần đúng cách nhau không quá 5 giây. Mỗi lần đúng gây `25 + min(25, max(0, chuỗi − 1) × 5)` sát thương lên từng đối thủ còn sống và ghi điểm bằng bốn lần sát thương cơ sở. Ghép sai xóa chuỗi và khóa ghép 1 giây. Người hết máu được xem tiếp. Trận dừng khi còn một người sống, hết cặp hoặc hết giờ. Xếp hạng theo máu còn lại rồi tổng sát thương thực tế đã trừ khỏi thanh máu đối thủ. Nếu hai tiêu chí bằng nhau thì đồng hạng. Người rời phòng không còn là mục tiêu.
- **Công bằng và giới hạn**. Máy chủ ghi thời điểm nhận, giữ khóa hàng khi chiếm từ hoặc ghép cặp và dùng UUID để nhận diện lệnh gửi lại. Nếu hai người cùng nộp một mục, giao dịch giữ khóa trước sẽ chốt mục đó. Hạn vòng dùng đồng hồ máy chủ. Độ trễ mạng và thứ tự chờ khóa có thể ảnh hưởng kết quả. Lưới kana và từ, nghĩa trên bảng đều công khai, nên công cụ có thể giải hoặc tra cứu. Điểm trận chỉ phục vụ kết quả đối kháng và không cộng vàng hay điểm ví.

Phần B có cấu hình ở `shared-games/room-phase-b.json`. Bộ kiểm thử Python và TypeScript cùng đọc `backend/tests/fixtures/room_phase_b_cases.json`. Các vòng, lựa chọn cá nhân và kết quả dùng bảng phòng hiện có. Bản xuất giới hạn theo tài khoản và chỉ mở dữ liệu chấm bài khi vòng kết thúc. Khi xóa tài khoản, máy chủ xóa lượt nộp, kết quả và trạng thái chiến đấu của tài khoản đó, đồng thời ẩn danh các từ người đó đã chiếm.

### Đối chiếu Python và TypeScript

Hai bộ kiểm thử đọc `backend/tests/fixtures/room_rule_cases.json`. Với đề ngẫu nhiên, bộ kiểm thử xác nhận số lựa chọn, điều kiện lọc, phép thế và gợi ý trên mỗi nền tảng. Thứ tự lựa chọn và cách xáo trộn có thể khác nhau.

| TypeScript | Python | Cách dùng trong phòng |
| --- | --- | --- |
| `hiragana`, `katakana`, `firstKana`, `lastKana` | `fold_kana`, `katakana`, `first_kana`, `last_kana` | Chuẩn hóa cách đọc, kiểm tra bài kana và từ nối |
| `answerOf`, `fallingDistractors`, `question`, `fallingRules`, `fallingPoints` | `falling_answer`, `falling_distractors`, `falling_question`, `falling_rules`, `falling_points` | Đề Kanji và điểm theo đồng hồ máy chủ. Lịch thả chữ của chế độ chơi đơn được đối chiếu riêng |
| `kanaWord`, `cipherCandidates`, `cipherPoolForProgress`, `createCipher`, `revealCipher`, `solveCipher`, `cipherPoints` | `kana_word`, `cipher_candidates`, `cipher_pool_for_progress`, `create_cipher`, `reveal_cipher`, `solve_cipher`, `cipher_points` | Tạo đề, cho kana ban đầu và chấm bài. Phòng chưa có thao tác xin gợi ý |
| `legalWords`, `shiritoriChoices`, `shiritoriStart`, `shiritoriPoints`, `roomShiritoriError` | `legal_words`, `shiritori_choices`, `shiritori_start`, `shiritori_points`, `room_shiritori_error` | Phòng kiểm tra từ nhập tự do và chấm theo chuỗi đúng. Bộ tạo đáp án chọn của chế độ chơi đơn được đối chiếu riêng |
| `roomRacePoints` | `room_race_points` | Thưởng thứ tự nộp đúng do máy chủ xác định |

### Đồng bộ dữ liệu tiếng Nhật

Sau khi sửa `catalog.json`, `stroke-catalog.json`, `KANJIVG_LICENSE.md`, `room-phase-a.json` hoặc `room-phase-b.json` trong `shared-games`, chạy các lệnh sau từ thư mục gốc.

```sh
python backend/scripts/sync_minigame_catalog.py
python backend/scripts/sync_minigame_catalog.py --check
```

Đưa gói sinh tự động trong `backend/app/data` vào cùng bản cập nhật. Gói chứa 612 mục Kanji, 512 từ, 612 bộ nét có giấy phép kèm theo và cấu hình hai phần. Python lấy từ để tạo lưới và ghép cặp từ chính gói này. `--check` đối chiếu bản đóng gói với nguồn. Dockerfile kiểm tra lúc dựng ảnh, Compose kiểm tra lúc khởi động với thư mục backend được gắn. Cả hai dùng `python scripts/sync_minigame_catalog.py --verify-bundled` trong thư mục backend để kiểm tra SHA-256, số lượng và sự tương ứng giữa Kanji và nét viết. Bản chạy chỉ cần thư mục backend.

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

Web hỗ trợ cả năm trò Đợt 2 trong cùng phòng với Expo. Trong trí nhớ, lưới sáng từng ô theo giờ máy chủ và tự nộp khi đủ chuỗi. Có thể bấm ô hoặc dùng phím số 1–9. Đua nét thiếu dùng phím 1–4. Ghép từ hỗ trợ chọn thẻ bằng chuột hoặc phím số, bỏ thẻ cuối và xóa khay. Máy chủ công bố người về nhất khi chốt vòng và gửi đủ thứ tự trong kết quả trận.

Săn từ cho kéo từ đầu đến cuối rồi thả để nộp. Có thể dùng Tab và Enter để chọn hai đầu rồi bấm nút nộp. Gợi ý hiển thị người chiếm; tọa độ được giữ riêng, nên trình duyệt chỉ tô đường do chính phiên đó gửi và được xác nhận. Đấu quái gửi cặp khi người chơi chọn đủ một từ và một nghĩa, giữ vị trí các thẻ còn lại và dùng máu máy chủ công bố.

Trên web, vào **Minigame → Chơi cùng bạn**. Tạo phòng để lấy mã hoặc gửi liên kết mời. Trên Expo, mở **Minigame → Chơi cùng bạn → Nhập mã phòng**. Hai thiết bị đăng nhập bằng hai tài khoản và trỏ tới cùng backend qua `VITE_API_BASE_URL` và `EXPO_PUBLIC_API_URL`, với tiền tố `/api`.

1. Chọn sẵn sàng ở hai thiết bị rồi bắt đầu từ phía chủ phòng. So sánh câu hỏi, đồng hồ và điểm. Trên web, dùng phím **1–4** cho Kanji. Với kana và Shiritori, nhập qua IME tiếng Nhật. Lần nhấn Enter để xác nhận chữ đang ghép chưa được tính là nộp.
2. Thử giới hạn nộp ở trò kana và nhập từ sai ở lượt Shiritori. Trong trận đua, so sánh đáp án khi hết giờ và người đúng đầu tiên ở bảng điểm từng vòng.
3. Chuyển thẻ web hoặc đưa Expo xuống nền rồi trở lại trong ngưỡng giữ chỗ. Để thử HTTP dự phòng, chặn riêng WebSocket Upgrade tại proxy kiểm thử, giữ các yêu cầu GET/POST hoạt động, rồi kiểm tra dòng **Đã kết nối qua cập nhật định kỳ**.
4. Thử web sáng/tối, cửa sổ rộng/hẹp, phím Tab và Giảm chuyển động. So sánh ví trước và sau trận.
5. Với Đợt 2, dùng một trình duyệt và một điện thoại vào cùng mã. Thử theo thứ tự trí nhớ, ghép từ, nét thiếu, săn từ, đấu quái. Ở săn từ hãy cùng chọn một từ, rồi thả chuột ngoài lưới và thử thao tác Tab. Ở đấu quái hãy ghép cùng cặp, đổi sang thẻ trình duyệt khác giữa trận và kiểm tra máu, kết quả khi quay lại.

Danh sách trong sảnh thể hiện người còn ở phòng. API hiện chưa cung cấp trạng thái kết nối riêng của từng người. Trong lúc công bố ở trò đua, web có thể xác định người đúng đầu tiên từ hai bảng điểm máy chủ của cùng vòng. Nếu thiếu bảng điểm trước khi chốt, xem thứ tự đã xác nhận trong kết quả trận.

### Qua API

Áp dụng Alembic đến revision `0043` trên cơ sở dữ liệu thử nghiệm, rồi mở hai phiên đăng nhập độc lập. Tạo phòng từ màn Minigame hoặc bằng API. Vào cùng mã, chọn sẵn sàng ở cả hai và bắt đầu từ phía chủ phòng.

1. Với Kanji, nộp hai câu đúng ở hai thời điểm và quan sát điểm chỉ hiện khi hết vòng. Nộp lại với cùng `request_id` để kiểm tra chống trùng.
2. Với kana, nhập đáp án vài lần. Quan sát máy chủ chỉ xác nhận đã nhận bài trước hạn và từ chối lần thử thứ tư.
3. Với Shiritori, nối một từ hợp lệ, rồi thử sai âm đầu ở lượt tiếp theo. Kiểm tra kết cục trên bảng kết quả.
4. Tắt WebSocket của một phiên và kiểm tra ảnh chụp qua HTTP. Khởi động lại backend giữa ván và vào lại cùng mã trong ngưỡng mất kết nối. Rời sảnh bằng tài khoản chủ phòng để kiểm tra chuyển chủ.
5. So sánh ví trước và sau trận. Xuất dữ liệu của hai tài khoản để kiểm tra quyền riêng tư và lịch sử cá nhân.
