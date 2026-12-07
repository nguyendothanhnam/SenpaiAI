# Từ vựng N5/N4 cho minigame

`vocabulary-n5-n4.json` bổ sung 145 từ độc lập (75 N5, 70 N4) cho các trò chơi.
Không tách từ tự động từ câu ví dụ và không đổi cấp của từ N3. Bản phái sinh
được phát hành theo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

Nguồn: [OpenJLPT](https://github.com/evanclan/OpenJLPT), revision
`c42fd9fa3777bfc1775446f7c418d549dfd6e4cf`. Tập con dùng từ, cách đọc và cấp độ
trong `data/json/vocab/n5.json` và `n4.json`; mã SHA-256 của hai tệp gốc ghi
trong JSON. Chọn cách đọc đầu tiên khi có nhiều cách viết bằng dấu `/`; từ chỉ
viết kana dùng chính từ đó làm cách đọc. Nghĩa Việt được biên tập riêng.

Ghi công theo [NOTICE của nguồn đã ghim](https://github.com/evanclan/OpenJLPT/blob/c42fd9fa3777bfc1775446f7c418d549dfd6e4cf/NOTICE.md):

- JMdict/EDICT của EDRDG: cách đọc và nghĩa gốc, CC BY-SA 4.0;
  https://www.edrdg.org/ và https://www.edrdg.org/edrdg/licence.html.
- Jonathan Waller: các nhóm cấp JLPT cộng đồng, CC BY;
  https://www.tanos.co.uk/jlpt/.
- OpenJLPT tổng hợp dữ liệu, CC BY-SA 4.0. Không sử dụng câu Tatoeba trong
  tập con này. Các cấp là phân loại cộng đồng, không phải danh sách thi chính thức.

Tạo lại danh mục: `backend/venv/Scripts/python.exe scripts/build_minigame_catalog.py`,
sau đó `backend/venv/Scripts/python.exe backend/scripts/sync_minigame_catalog.py`.
Cả hai lệnh chỉ tạo tệp dữ liệu trong repo, không sửa DB hay tiến độ người học.
Giữ `vocabulary-n5-n4.json` cùng danh mục khi phân phối; API backend cần tệp
`app/data/minigame_words.json` đã đồng bộ để nhận diện từ trong báo cáo/ôn tập.
