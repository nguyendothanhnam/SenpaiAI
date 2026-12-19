# SenpaiAI · Thiết kế linh thú học tập và kinh tế Vàng

Tài liệu đề xuất cho web, backend và Expo trên nhánh `mobile`. Các đoạn ghi **hiện có** mô tả mã đã đọc. Các giá, công thức và hợp đồng ghi **đề xuất** là thông số để duyệt. Hai giả định cần xác nhận là dùng chung ví điểm hiện có và chỉ đổi tên hiển thị thành **Vàng**, đồng thời mèo và cún dùng chung mã vật phẩm, giá, hiệu ứng và điều kiện mở khóa. Hai loài có lớp ảnh trang phục riêng để vừa thân. Không có tiền thật, đổi Vàng ra tiền, trao đổi giữa người dùng hay vật phẩm ngẫu nhiên.

## 1. Kiểm kê tiền tệ và cách đổi tên

| Tầng và bề mặt | Tên hoặc trường đang dùng | Xử lý đề xuất |
|---|---|---|
| Backend · hồ sơ và xuất dữ liệu | `users.exercise_points` có mặc định 0 từ revision `0004`, vẫn nằm trong schema người dùng, cột xuất dữ liệu và báo cáo HTML với nhãn **Điểm bài tập / Exercise points**. `nav.exercisePoints` còn trong tài nguyên dịch. | Giữ định danh và giá trị cũ. Nếu còn hiển thị trong bản xuất, dùng “Điểm bài tập (cũ)”. Tra cứu mã hiện tại không tìm thấy dịch vụ cấp thưởng hay mua hàng ghi vào cột này. Không suy diễn giá trị lịch sử bằng 0 và không cộng cột này vào ví. [Model](../backend/app/models/database.py), [migration 0004](../backend/alembic/versions/0004_user_exercise_points.py), [báo cáo xuất](../backend/app/services/personal_export.py) |
| Backend · ví, sổ cái, cửa hàng | `user_game_profiles.points_balance`, `point_transactions.amount/balance_after`, `price_paid`, `/rewards/me`, `/rewards/transactions`, `/rewards/shop`, `insufficient_points`. Bản xuất có **Ví điểm và chuỗi ngày**, **Sổ điểm**, **Số dư điểm thưởng**, **Biến động điểm**. | Giữ toàn bộ cột, trường JSON, mã lỗi, lý do đã lưu và tỷ lệ 1:1. Đổi nhãn trên HTML, chú giải CSV, mô tả các bảng trong giao diện xuất. Giao diện sổ cái ưu tiên dịch theo mã loại giao dịch, dùng nhãn chung cho loại lịch sử chưa nhận diện. [Rewards API](../backend/app/api/rewards.py), [nhãn xuất backend](../backend/app/data/personal_export_labels.json), [API xuất cũ](../backend/app/api/auth.py) |
| Backend · nhiệm vụ và minigame | `points_awarded`, `base_points`, `correct_points`, `streak_bonus`. Minigame dùng `coins`, `daily_cap`, `earned_today`, `remaining_today` và `MINIGAME_DAILY_COIN_CAP`. Cả hai luồng ghi đúng cùng ví qua `award_points`. Nhãn xuất minigame có **Xu thưởng**. | Giữ hợp đồng và biến cấu hình cũ. Hiển thị **Vàng thưởng nhiệm vụ**, **Vàng thưởng chuỗi ngày**, **Vàng thưởng minigame**. [Nhiệm vụ](../backend/app/services/daily_task_service.py), [minigame](../backend/app/services/minigame_rewards.py) |
| Web · thanh điều hướng và hồ sơ | `nav.rewardPoints` (**Điểm thưởng**) ở số dư thanh đầu và menu tài khoản. `profile.pointsBalance`, `pointsExplanation`, `calendarDayWithPoints` hiển thị **Điểm hiện có**, **điểm thưởng trong ví**, lịch thưởng và phần xuất dữ liệu. | Chuyển các bề mặt này sang cùng nhãn Vàng. [Layout](../frontend/src/components/Layout.tsx), [UserMenu](../frontend/src/components/layout/UserMenu.tsx), [Hồ sơ](../frontend/src/pages/Profile.tsx), [Lịch](../frontend/src/components/profile/ActivityCalendar.tsx) |
| Web · nhiệm vụ, cửa hàng, cài đặt | `common.daily.*` có **điểm**, nhận thưởng, đơn vị số dư và breakdown, `common.themeShop.*` có giá, số dư, thiếu điểm và xác nhận mua, `settings.locked/lockedMessage`, `errors.details.insufficient_points`. | Dịch giá, số dư, thiếu Vàng, lịch sử và trạng thái chờ bằng cùng đơn vị. Soát cả tooltip và nhãn đọc màn hình. [DailyChallenge](../frontend/src/pages/DailyChallenge.tsx), [ThemeShop](../frontend/src/pages/ThemeShop.tsx), [Settings](../frontend/src/pages/Settings.tsx), [common.vi](../frontend/src/i18n/locales/vi/common.json) |
| Web và Expo · minigame | `common.minigameCoins.*` có **Xu thưởng minigame**, **+N xu**, **Ví của bạn: N xu**, trần, nhắc nhận thưởng, trạng thái ngoại tuyến. `common.arcade.heroReward/reward/rewardNotice` có **xu**. Bản Anh dùng **coins** tại các màn này và **points** cho ví/cửa hàng/nhiệm vụ. | Dùng Vàng/Gold cho khoản có biên lai máy chủ. Giữ **điểm ván chơi / score**, kỷ lục, sao, XP chiến dịch cục bộ và điểm bài kiểm tra theo ngữ cảnh. Tránh chuỗi luật cố định bằng cách nội suy giá trị `policy` trả từ máy chủ. [Web GameFrame](../frontend/src/components/minigames/GameFrame.tsx), [Web CoinOverview](../frontend/src/components/minigames/CoinOverview.tsx), [Web CoinReward](../frontend/src/components/minigames/CoinReward.tsx), [HeroBanner](../frontend/src/components/gameHub/HeroBanner.tsx), [Expo MiniGameScreen](../mobile/src/screens/MiniGameScreen.tsx), [Expo CoinOverview](../mobile/src/components/minigames/CoinOverview.tsx), [Expo CoinReward](../mobile/src/components/minigames/CoinReward.tsx), [shared-games](../shared-games/reward-client.ts) |
| Expo · nhiệm vụ, hồ sơ, cửa hàng giao diện | Dùng các namespace chung `daily`, `profile`, `nav`, `themeShop` cùng các khóa riêng `mobile.rewardsUnavailable`, `phase1.daily.finish/historyDone`, `phase3.historyRow/resetWarning/resetDone/deleteWarning/exportTables` và nhóm `shop.*` xác nhận giá, số dư, thiếu điểm. | Đổi toàn bộ nhãn thuộc ví, gồm hộp thoại và nhãn trợ năng. Các thông báo tự luyện phân biệt “không cộng Vàng vào ví” với điểm tự chấm trên máy. [Tài nguyên chung Expo](../mobile/src/i18n/resources.ts), [Tài nguyên riêng Expo](../mobile/src/i18n/locales/vi.json), [DailyScreen](../mobile/src/screens/DailyScreen.tsx), [RewardSummary](../mobile/src/components/daily/RewardSummary.tsx), [ProfileScreen](../mobile/src/screens/ProfileScreen.tsx), [ThemeShopScreen](../mobile/src/screens/ThemeShopScreen.tsx) |
| Web · thực tập và chuỗi thưởng khác | Modal thư mời ghi **+EXP & +Điểm** qua `offer_letter.points_reward`. Backend hiện ghi ví **50** khi đỗ phỏng vấn và **25** khi hoàn thành tình huống. Payload thư mời có thể hiển thị **60** cho nhánh CV dù luồng ví hiện ghi **50**, và payload thưởng được tạo cả khi trượt. Điểm năng lực, điểm /100 và EXP thực tập là số đo riêng. | Đưa nhãn tiền tệ vào i18n và lấy số Vàng đã ghi sổ để xác nhận thưởng trên UI. Ghi nhận sai lệch 60/50 vào danh sách kiểm thử trước khi đổi nhãn, giữ công thức thực tập ngoài phạm vi kinh tế linh thú. [Thưởng thực tập](../backend/app/services/internship_service.py), [OfferLetterModal](../frontend/src/components/internship/OfferLetterModal.tsx) |
| Web và Expo · bản thử linh thú trong cây làm việc | Hai `PetCard` dùng `pets.points/feed/error.insufficient_points`, với giá và số dư từ API. | Xem là bề mặt cần đổi nhãn nếu bản thử được giữ. Bản thiết kế này không có mã thay thế. [Web PetCard](../frontend/src/features/pets/PetCard.tsx), [Expo PetCard](../mobile/src/components/PetCard.tsx), [pets.vi](../frontend/src/i18n/locales/vi/pets.json) |

**Ranh giới đổi tên.** Số dư tiêu được là `points_balance`. Điểm đúng/sai, điểm năng lực JLPT, điểm luyện viết/nghe, điểm ván và XP cục bộ là kết quả học hoặc cơ chế chơi. Tránh thay toàn cục khóa chung `common.points` hoặc những từ “điểm” trong câu hướng dẫn. Chạy kiểm kê tương đương ở `en`, bao gồm literal, định dạng số và nhãn phát âm.

**Khóa dịch đề xuất.** Thêm nhánh chung `common.currency.gold` với `amount` nội suy số đã định dạng (“{{amount}} Vàng” / “{{amount}} Gold”), `balance` (“Số dư · {{gold}}” / “Balance · {{gold}}”), `received`, `price`, `insufficient` và `remaining`. Khóa theo màn giữ phần câu giàu ngữ cảnh và nhận `{{gold}}` từ formatter chung. Expo tiếp tục đọc namespace web dùng chung qua `resources.ts` và polyfill hiện có. Backend dùng bộ nhãn báo cáo `vi/en` tương ứng cho bản xuất. Không ghép chuỗi tiếng Việt vào bản Anh. Giữ khóa cũ trong một vòng chuyển tiếp cho màn chưa chuyển. Kiểm tra key, placeholder và chuỗi hiển thị còn sót trên cả hai locale.

## 2. Hạ tầng dùng lại và rủi ro

| Hạ tầng hiện có | Điểm gắn kết cụ thể | Rủi ro mở rộng và cách kiểm soát |
|---|---|---|
| Ví và sổ cái | `UserGameProfile` có CHECK số dư không âm. `PointTransaction` có UNIQUE `idempotency_key`, CHECK biến động khác 0, số dư sau ghi và tham chiếu nghiệp vụ. `award_points` khóa/đọc lại hồ sơ ví, dùng cả cho mua đồ và thưởng. | Đua khởi tạo hồ sơ ví nếu chưa có dòng, deadlock giữa ví và khóa tài khoản, chi trùng khi response mất. Khởi tạo ví bằng thao tác nguyên tử dưới quy ước khóa, debit và nhập kho chung transaction, lưu idempotency và render từ trạng thái máy chủ. [Model](../backend/app/models/database.py), [dịch vụ ví](../backend/app/services/rewards_service.py) |
| Cửa hàng giao diện | Danh mục server-owned. Theme classic miễn phí, theme trả phí 500 và hình nền 150. Dùng lại xác nhận giá, trạng thái sở hữu, refresh số dư và cache theo tài khoản. | Cửa hàng linh thú cạnh tranh cùng ví, hàng tiêu hao khác unlock vĩnh viễn. Giữ catalog và tồn kho riêng, không thêm `item_type` vào luồng equip theme cũ, không tính trừ dựa vào cache UI. [Danh mục](../backend/app/core/rewards_config.py), [điều phối mua Expo](../mobile/src/features/shop/actions.ts) |
| Nhiệm vụ và chuỗi ngày | `DailyTask` duy nhất theo user/ngày. Khi hoàn thành, ghi `daily:<task_id>` và `streak:<task_id>`. Thưởng hiện có là 20 + 2/lượt đúng + 10 nếu đúng hết câu chấm và có ít nhất một câu chấm, cộng `2 × min(streak,7)` và mốc 7/30/100 lần lượt 50/200/500. Flashcard tự nhớ không thuộc mẫu số chấm. | Gắn xuất sự kiện sau khi hoàn thành có nguồn, giữ giá trị thưởng và hợp đồng hiện tại. Ôn lại và mở review không cấp thêm. Nhánh phát bù phải giữ `completed_at`, ngày nguồn và phase bật của linh thú. Tránh cấp EXP trùng cho kỹ năng nhúng trong nhiệm vụ. [Daily API](../backend/app/api/daily.py), [tính thưởng](../backend/app/services/daily_task_service.py) |
| Thưởng minigame có biên lai | Server cấp biên lai theo `(user_id, client_id)`, khóa dòng user, chỉ một lượt mở mỗi tài khoản, giới hạn tuổi 7.200 giây, chặn elapsed vượt thời gian server theo dung sai hiện có, hoàn tất một lần. Vàng ghi với `minigame:<receipt>`. Mức 20/ván và mặc định 100/ngày theo giờ kết thúc. | Bộ đếm đúng/sai nằm trên thiết bị và chỉ được kiểm tra tính nhất quán. Tuyệt đối không cấp thêm ví ngoài trần phân hệ. Gắn buff Vàng vào phép tính trước lúc ghi biên lai, cùng transaction. Ván thoát, hết hạn, không có lần đúng hoặc bị thay thế không được buff. Nhánh offline cục bộ không mở nguồn thưởng mới. [Minigame API](../backend/app/api/minigame_rewards.py), [chính sách thưởng](../backend/app/services/minigame_rewards.py) |
| Năng lực người học | Dùng `PlacementAttempt`, `placement/profile/summary`, `LearningSnapshot`, mastery và roadmap để biết nguồn bằng chứng và gợi ý học. | `current_jlpt_level` có thể là thủ công. Snapshot có cửa sổ thời gian, giới hạn dòng, có hoạt động chỉ tự đánh giá. Tích lũy ngày học bằng sự kiện tin cậy dành riêng cho mốc. Xác minh bài placement với bản ghi chủ tài khoản, v2, hoàn thành, xác nhận, `evidence_status=sufficient`, không demo, `estimated_level` đạt. Không coi ước lượng là chứng chỉ. [Hồ sơ năng lực](../backend/app/services/placement_profile.py), [lịch sử bằng chứng](../backend/app/services/learning_history.py), [chấm placement](../backend/app/services/placement_scoring.py) |
| Nhắc học và thông báo | Scheduler tạo thông báo trong app/Web Push với khóa chống trùng, cài đặt múi giờ, khung yên lặng, snooze và tối đa mỗi ngày. Expo còn có lịch nhắc cục bộ. | Có thể gửi hai lần qua nhánh server/cục bộ hoặc nhiều worker. MVP chỉ đổi trạng thái trong app. Nếu mở nhắc riêng sau này, mặc định tắt, dùng cùng giới hạn, khóa `pet:<kind>:<user>:<ngày nhắc>`, chọn một kênh có quyền gửi, vô hiệu hóa khi tắt tính năng hoặc ngủ. Không gửi thông báo thúc giục mua thức ăn. [Nhắc học](../backend/app/services/reminder_service.py), [Thông báo](../backend/app/api/notifications.py), [Expo local scheduler](../mobile/src/features/reminders/LocalReminderController.ts) |
| Múi giờ | `APP_TIMEZONE` mặc định `Asia/Ho_Chi_Minh`, `app_today()`, `minigame_rewards.day_window()`. Cài đặt múi giờ nhắc học riêng. | Lưu mọi timestamp UTC và khóa ngày theo múi giờ ứng dụng. Đổi múi giờ thiết bị hoặc lịch nhắc không được đổi ngày kinh tế. Ván qua nửa đêm lấy ngày hoàn tất, riêng nhiệm vụ theo `task_date` đã xác nhận. Tính decay bằng giờ UTC thực trôi qua. [Config](../backend/app/core/config.py), [helper](../backend/app/core/timezone.py) |

## 3. Trạng thái, chăm sóc và tiến hóa

**Vòng đời.** Bật bằng hành động nhận nuôi rõ ràng, miễn phí, một linh thú/tài khoản trong MVP. Chọn mèo hoặc cún. Đặt tên tùy chọn, mặc định lấy khóa dịch theo loài. Tên chuẩn NFC, cắt khoảng trắng thừa, 1–24 ký tự Unicode hiển thị, lọc ký tự điều khiển và không render dưới dạng HTML. Tên riêng, loài, XP, túi, trang bị, giai đoạn, mốc ngày học được lưu phía server. Cấp, tiến độ đến cấp tiếp theo và tâm trạng được server suy ra. Tắt tính năng đóng băng chỉ số, chặn hành động linh thú lẫn buff mới, vẫn duy trì học và ví cũ. Bật lại tiếp tục trạng thái đã lưu. Không cấp bù EXP trong thời gian tắt. Nếu bật lại đúng ngày đã nhận chăm sóc hoặc thưởng trước khi tắt, bộ đếm ngày cũ vẫn áp dụng.

**Công thức thời gian.** Sau nhận nuôi bắt đầu `S=65` (độ no), `H=65` (hạnh phúc). Lưu snapshot `S₀, H₀, t₀`, `last_interaction_at` và trạng thái bật. Khi đang bật, đặt `t_sleep = last_interaction_at + 168 giờ`, `h = max(0, (min(now, t_sleep) − t₀) / 1 giờ)`. Khi đọc, máy chủ tính `S = max(20, S₀ − 8 × h/24)`, `H = max(25, H₀ − 5 × h/24)`. Phép cộng chặn trên ở 100. Lưu bằng đơn vị số nguyên đủ nhỏ theo thời gian hoặc số thập phân cố định, chỉ làm tròn lúc trả số hiển thị. Ví dụ sau 48 giờ từ 65/65 còn 49/55. Sau 7 ngày còn 20/30, ngày 30 vẫn còn 20/30 nếu vắng liên tục. Tính snapshot dưới khóa khi ghi, GET chỉ đọc trạng thái suy ra, không cần cron chỉnh mọi hồ sơ.

**Chăm sóc và ngủ.** Mỗi ngày có một lần cộng miễn phí **+12 độ no, +5 hạnh phúc** từ hoạt động đủ điều kiện đầu tiên có bằng chứng máy chủ lúc đang bật. Trong mô phỏng, chăm sóc được tính trước tổng EXP ngày. Tích hợp thật materialize decay và áp chăm sóc trước khi tính buff của chính sự kiện đầu tiên. Cho ăn tối đa một lần/ngày tổng qua mọi món, thức ăn có thể tích kho. Sau 168 giờ vắng, ưu tiên tâm trạng **ngủ**, dừng giảm. Cho ăn thành công, hoàn tất hoạt động đủ điều kiện hoặc bấm “Đánh thức” xác thực sẽ tiếp tục từ snapshot hiện tại. Mở trang đơn thuần không đánh thức. Sau khi ngủ hoặc tắt, thiết lập neo thời gian mới trước khi tiếp tục, tránh tính lùi hoặc ăn mòn trong khoảng đã đóng băng. Tâm trạng lúc thức ưu tiên **đói** nếu S < 45, rồi **vui** nếu S ≥ 70 và H ≥ 60, còn lại **bình thường**. **Ăn** và **lên cấp** là phản hồi ngắn xác nhận từ server, không là trạng thái kinh tế. Linh thú luôn còn ở tài khoản, kể cả ở mức sàn lâu ngày.

**EXP và mốc.** Với cấp L từ 1 đến 30, EXP tích lũy tối thiểu là `30 × (L−1) + 10 × (L−1)²`. Bước từ L sang L+1 cần `20L + 20`. Các mốc L1/L3/L5/L7/L10/L15/L30 lần lượt **0/100/280/540/1.080/2.380/9.280**. EXP dư khi chạm cấp 30 không chuyển thành Vàng. Ngày học linh thú là ngày ứng dụng có ít nhất một sự kiện đủ điều kiện thuộc nhóm học có máy chủ xác nhận, trừ minigame đứng một mình. Không dùng lượt mở app, giờ thiết bị hoặc placement đứng một mình để tính ngày học.

| Giai đoạn | Điều kiện mở | Quyền lợi |
|---|---|---|
| Bạn nhỏ · `young` | Nhận nuôi | Mèo/cún, thức ăn cơ bản, lựa chọn tên |
| Bạn học · `companion` | Cấp ≥ 5 và ≥ 7 ngày học khác nhau | Ngoại hình mới khi có tài nguyên, mở điều kiện mua áo |
| Bạn đồng hành · `mentor` | Cấp ≥ 10 và **30 ngày học**, hoặc cấp ≥ 10, **21 ngày học** và bài đánh giá SenpaiAI đã xác nhận ước lượng **N4 trở lên** | Biến thể hình ảnh, lời ghi nhận mốc. Không tăng quyền thưởng, điểm luyện tập hay giới hạn Vàng |

Mỗi mốc mở được ghi một lần `pet-stage:<pet_id>:<stage>`, giữ sau tạm dừng hoặc thay đổi ước lượng. MVP dùng lối mốc theo ngày học trước nếu chưa kiểm chứng liên kết placement. Thứ bậc N5 → N1 dùng quy ước hệ thống, không so chuỗi.

## 4. Nguồn EXP và Vàng

Bảng dùng Vàng hiện có. Khuyến nghị **0 Vàng mới** ở ngữ pháp/nghe/flashcard/kanji trong đợt đầu. Người học vẫn kiếm Vàng theo nhiệm vụ hoặc minigame đã có, và các hoạt động chuyên sâu giúp tiến hóa linh thú. Các khóa dưới đây đều được namespace theo tài khoản. Ngày nguồn lưu trên sự kiện, không dùng ngày gửi lại.

| Nguồn đã kiểm tra | Điều kiện thưởng linh thú đề xuất | EXP cơ bản và trần/ngày | Vàng và khóa nguồn |
|---|---|---|---|
| Nhiệm vụ hằng ngày, `DailyTask` hoàn thành | Hàng nhiệm vụ có `completed_at`, loại trừ replay/ôn lại. Không cấp EXP riêng cho các mục nhúng. | +18, 1 nhiệm vụ/ngày | Công thức và chuỗi ngày hiện có. `daily:<task_id>`, `streak:<task_id>`. EXP `daily:<task_id>` trong sổ sự kiện EXP và unique ngày. |
| Luyện ngữ pháp, `LearningSession` + `GrammarPracticeAttempt` | Phiên standalone đã đóng, ít nhất 5 câu thực sự đã chấm với ít nhất 3 câu khác nhau qua server. Loại việc bấm hoàn tất phiên rỗng và lặp nguyên bộ trong ngày. | +8, 1 phiên/ngày | 0, `grammar:<session_id>` và dấu nội dung đã tính trong ngày. [Điểm cuối phiên](../backend/app/api/grammar_practice.py) |
| Nghe, `ListeningAttempt` | Bài hệ thống, có ít nhất 3 câu máy chủ chấm, đã nộp hết. Mỗi bài + phiên bản chỉ thưởng một lần trong cửa sổ 7 ngày (mọi mode), tránh mỗi POST tạo attempt mới rồi nhận lặp. | +8, 1 bài/ngày | 0, `listening:<lesson_id>:<revision>:<window>`. Lưu thời điểm thưởng cuối cho bài/phiên bản để áp cửa sổ trượt thực. [Điểm cuối nghe](../backend/app/api/listening.py) |
| Flashcard, review/phiên học máy chủ | Ít nhất 10 thẻ đến hạn khác nhau thuộc bộ đồng bộ, chỉ tính khi cả đợt đã ghi. Không tính import, preview, chấm local, tự lặp thẻ cùng ngày hay bài đánh giá năng lực. | +6, 1 đợt/ngày | 0, `flashcard:<app_day>:<batch>`. Khóa riêng card/day để gộp các lần tải lại phiên. [Review API](../backend/app/api/flashcards.py) |
| Kanji, `UserKanjiStudyProgress` hoặc kết quả luyện viết | Tối thiểu 3 chữ khác nhau được xác nhận lần đầu từ tiến độ ôn/quiz, hoặc lượt luyện viết có kết quả máy chủ đạt. Cùng chữ từ nhiều adapter chỉ tính một lần trong ngày và câu đã tính trong nhiệm vụ không tính lại. | +6, 1 đợt/ngày | 0, `kanji:<app_day>` và chữ/ngày. Endpoint review là đánh dấu tiến độ có chủ sở hữu, không tự chứng minh người học viết đúng. [Kanji study](../backend/app/api/kanji_study.py) |
| Minigame, `MinigameRewardRound` đã kết thúc hợp lệ | Có ≥ 1 đúng, không thoát, không hết hạn, không bị thay thế. Khi hết hạn mức Vàng vẫn cho EXP trong giới hạn 2 biên lai hợp lệ đầu ngày, kể cả cap môi trường bằng 0. Không tính lượt chơi ngoại tuyến chưa đăng ký. | +3/ván, tối đa 6/ngày. Không tính ngày học cho tiến hóa hoặc lượt chăm sóc miễn phí khi chỉ chơi. | Thưởng hiện tại và tối đa +2 từ buff khi còn chỗ, cùng `minigame:<receipt>`. Khóa EXP theo UUID biên lai, cap theo ngày hoàn tất. |

**Trần tổng.** Tối đa **40 EXP cơ bản và 6 EXP thêm/ngày** trước giới hạn cấp. Tính thưởng no/vui theo tổng EXP cơ bản đã ghi từ các sự kiện có trạng thái đủ điều kiện tại lúc cấp, lấy chênh lệch `floor(tổng/10)` trước/sau, tránh lợi dụng chia sự kiện nhỏ. Số cộng món bí đỏ dùng một lần cho sự kiện hợp lệ tiếp theo có EXP thực nhận, và cùng chia trần +6. Ghi cap bằng hàng bộ đếm khóa theo `(user, app_day, policy_version)` hoặc hàng người dùng + tổng sổ hiệu quả. Khi đổi phiên bản trong ngày không mở thêm hạn mức. Mô phỏng gom nguồn trong một lượt và giả định trạng thái đủ điều kiện giống nhau cho các sự kiện trong lượt đó.

**Giới hạn cũ.** Daily tối đa thường là 64 khi có đủ 10 câu chấm/đúng hết và chuỗi đã bão hòa. Ngày mốc cộng tối đa 50/200/500 ứng với chuỗi. Có 9 câu chấm thì tối đa thường là 62. Minigame `5 + 2 × min(đúng,5) + 5 nếu đúng ít nhất 5 và không sai`, tối đa 20/ván, 100/ngày mặc định. Thưởng minigame đã đủ trần thì giữ nguyên, không mượn từ ngày kế. Không áp giới hạn của linh thú lên luồng cũ.

## 5. Danh mục đề xuất và thực thi buff

Giá là Vàng nguyên. Cột giá là giá chạy kịch bản cơ sở. Sau mô phỏng, mức khuyến nghị cho cháo là **8** thay cho 12. Hai loài cùng hàng hóa và một bảng tiến độ. Tên Nhật là nội dung danh mục mang tính học từ vựng. UI vẫn dịch `vi/en`, tên Nhật có thể là dòng phụ.

| Mã · loại/ô | Tên Việt | Tên Nhật | Giá | Hiệu ứng máy chủ | Trần tác dụng | Điều kiện mở |
|---|---|---|---:|---|---|---|
| `rice_porridge` · tiêu hao | Cháo gạo | おかゆ | 12 | +24 no, +4 hạnh phúc | Chia một lượt ăn/ngày, chỉ số ≤ 100 | Nhận nuôi |
| `pumpkin_bites` · tiêu hao | Bánh bí đỏ | かぼちゃのおやつ | 26 | +38 no, +8 hạnh phúc, +3 EXP cho sự kiện hợp lệ kế tiếp trong ngày | Một lượt ăn/ngày, +3 một lần, chia trần +6 EXP/ngày, hết hạn lúc 00:00 | Cấp 3 |
| `ribbon_hat` · mũ | Mũ nơ | リボン帽子 | 100 | Mở lớp ảnh mũ cho cả hai loài | Một quyền sở hữu, một mũ đang đeo, +0 sức mạnh | Cấp 3 |
| `study_vest` · áo | Áo gile học tập | 勉強ベスト | 220 | Mở lớp ảnh áo | Một quyền sở hữu, một áo đang mặc, +0 sức mạnh | Cấp 5 và 7 ngày học |
| `round_glasses` · kính | Kính tròn | 丸眼鏡 | 360 | Mở lớp ảnh kính | Một quyền sở hữu, một kính đang đeo, +0 sức mạnh | Cấp 7 và 14 ngày học |
| `lucky_charm` · tiêu hao | Bùa may mắn nhỏ | 小さなお守り | 30 | Tối đa +2 Vàng ở ván hợp lệ người học chọn dùng bùa, chỉ tiêu hao nếu khoản thêm > 0 | Một lần thực nhận/ngày, tổng không vượt 20/ván và trần Vàng/ngày đang cấu hình | Cấp 4. Thí điểm sau kiểm thử biên lai |
| `time_ticket` · tiêu hao | Vé thêm giờ | 延長券 | 24 | +3 giây cho một ván Chơi tự do có chế độ hẹn giờ server xác thực | Một lần/ngày, một ván, thêm tối đa 3 giây. Không cộng trực tiếp Vàng và vẫn chịu trần hiện có | Cấp 4. Khóa phát hành đến khi có timer máy chủ và kiểm tra chế độ |

**Áp dụng buff.** Buff no/vui và món bí đỏ chỉ ảnh hưởng EXP linh thú. Bùa chỉ ảnh hưởng Vàng của lượt đã có biên lai. Máy chủ ghim phiên bản chính sách, loại ván đủ điều kiện và lựa chọn bùa vào biên lai ở bước mở. Khi kết thúc, tính `normal = min(thưởng cơ bản, còn lại trong ngày)`, `with_buff = min(thưởng cơ bản + 2, trần/ván, còn lại trong ngày)`, cấp phần chênh nếu còn quyền và linh thú bật. Hoàn tất biên lai, ghi sổ và trừ bùa cùng transaction. Đặt giữ bùa lúc mở với thời hạn biên lai, giải phóng khi bị thay thế, hết hạn, thoát hoặc chênh bằng 0. Hai tab không thể đặt giữ cùng một món. Giữ giới hạn ngày theo ngày hoàn tất. Kiểm tra lại khi nộp.

Vé thời gian hợp lệ cần profile ván do server cấp với `mode`, `started_at`, `deadline_at`, `duration_bonus_seconds`, thời hạn và định danh. Client dùng mốc để hiển thị đồng hồ. Máy chủ xác nhận lịch nhận tại kênh nộp đủ chặt để thực thi deadline, tách đồng hồ ván khỏi tuổi nhận biên lai. Nếu chưa xác thực được chế độ và thời điểm, vé hiển thị “Sắp có”, nút mua tắt. Không dùng trong placement, bài tập có chấm, chiến dịch xếp hạng hay đường xử lý điểm học. Trạng thái tài khoản tắt không cho mở buff mới. Nếu tắt trong một ván vé đã bắt đầu, server tôn trọng deadline đã cấp cho ván đó. Vàng bonus chưa chốt sẽ không áp dụng. Nếu vé đã được cấp deadline thì giữ tiêu hao khi người chơi thoát. Nếu chưa mở ván thì trả đặt giữ.

## 6. Mô hình dữ liệu và hợp đồng API đề xuất

| Bảng | Dữ liệu và bất biến |
|---|---|
| `user_pets` | Một hàng/account, khóa ngoại user, loài enum, tên, trạng thái bật, thế hệ bật/tắt hoặc các khoảng hiệu lực, EXP không âm, stage, snapshot no/hạnh phúc và mốc UTC. Cấp và tâm trạng suy ra. Version để phát hiện ghi dựa trên dữ liệu cũ. |
| `pet_inventory` | UNIQUE user/item, số lượng nguyên không âm, số lượng đang giữ ≤ tồn. Hàng bền lưu là 0/1. Catalog do cấu hình server quản lý với giá, SKU, ô, loài hiển thị, điều kiện, hiệu ứng và phiên bản. Đề xuất tối đa 20 bản mỗi hàng tiêu hao và 5 đơn mua/ngày trong MVP, độc lập trần sử dụng. |
| `pet_equipment` | UNIQUE pet/slot, slot mũ/áo/kính, tham chiếu item thuộc người dùng, đúng slot. Tháo ghi ô rỗng, trang bị không làm mất đồ. |
| `pet_exp_events`, `pet_learning_days`, `pet_daily_counters` | Sự kiện append-only theo user, nguồn và ID, ngày ứng dụng, XP gốc/buff/thực nhận và policy version. UNIQUE khóa nghiệp vụ. Ngày học duy nhất theo pet/ngày. Bộ đếm ngày cho nguồn, tổng, ăn, mua, buff và điểm chăm sóc miễn phí. Có thể snapshot chỉ số sau mỗi sự kiện chăm sóc. |
| `point_transactions` hiện có và `pet_operations` | Sổ Vàng duy nhất vẫn là `point_transactions`. Thêm code nguồn như `pet_purchase`. Mua ghi biến động âm và nhập kho nguyên tử. `pet_operations` lưu idempotency key, hash payload chuẩn, kết quả thao tác, giá đã chốt, phiên bản và mã giao dịch liên kết. TTL của cache response không được xóa dấu nguồn có thể cấp/trừ lại. |
| Biên lai minigame và outbox có chủ | Biên lai giữ policy/đặt giữ hoặc tham chiếu bảng reservation duy nhất theo receipt/item. For EXP ngoài ví, đề xuất ghi sự kiện nguồn tối giản vào outbox cùng transaction hoàn tất bài. Worker sau commit nạp ID gốc, áp EXP đúng một lần, retry và xử lý theo ngày và khoảng bật của thời điểm nguồn. Giai đoạn đầu có thể xử lý đồng bộ từng adapter với savepoint và test rollback, nhưng không để lỗi EXP làm hỏng hoàn thành bài. |

### Điểm cuối

Tiền tố đề xuất cho API mới là `/pets/{account_id}`, cung cấp cả biến thể có `/api` theo cách repo đăng ký router. Server kiểm tra tài khoản đường dẫn khớp user đã xác thực, và quyền sở hữu ở mọi ID. Account từ payload không cấp quyền.

| Thao tác | Đầu vào và phản hồi |
|---|---|
| `GET /pets/{account_id}` | Trả `pet: null` khi chưa nuôi hoặc snapshot trạng thái gồm `server_now`, `day`, `next_reset_at`, stage/EXP/no/vui và hành động hợp lệ, cửa sổ buff, số dư, version. Khi tắt trả đủ trạng thái để quyết định tiếp tục. GET không đổi chỉ số. |
| `POST …/adopt` · `PATCH …/name` | Nhận loài/tên và khóa chống trùng. Tên hợp lệ. Trả snapshot mới, 409 nếu đã nhận loài khác, yêu cầu trùng đúng payload trả kết quả ban đầu. |
| `POST …/wake` · `POST …/feed` | Đánh thức hoặc dùng một SKU đang sở hữu. Feed gửi ngày kỳ vọng cùng khóa request, server kiểm tra trần, số lượng, giao dịch kho, trạng thái mới và lý do nếu đủ no/đã ăn. Lỗi `day_changed` yêu cầu đọc lại, không tự gửi vào ngày kế. |
| `GET …/shop` · `POST …/purchases` | Danh mục trả giá, mô tả qua key dịch, hiệu ứng, tồn, khóa và điều kiện mở. POST nhận SKU, số lượng nguyên giới hạn, báo giá/phiên bản, ngày kỳ vọng và `Idempotency-Key`. Trả số Vàng đã trừ, số dư, tồn mới, ID sổ cái. Giá thay đổi thì 409 và xác nhận lại. |
| `PUT …/equipment/{slot}` | SKU hoặc `null` để tháo. Kiểm tra sở hữu, slot và tính tương thích. Trả toàn bộ trang bị đã xác nhận. |
| `PUT …/preferences` | `enabled` boolean và version để tránh tác vụ cũ ghi đè thao tác mới. Có thể kèm opt-in nhắc linh thú trong bản sau. Trả thời điểm server áp dụng, trạng thái đã đóng băng hoặc đã tiếp tục. |

**Giao dịch và thời gian.** Các luồng mới khóa theo thứ tự **user → ví (nếu có) → pet → kho/counter/biên lai**. Minigame hiện lấy user rồi ví khi hoàn tất, và kiểm biên lai trong phạm vi khóa user. Mở rộng phải giữ thứ tự tương thích, tránh lấy pet rồi gọi ví. Daily và cửa hàng cũ giữ khóa ví hiện tại. Khi cần gửi sự kiện linh thú chỉ enqueue trong giao dịch nguồn, không đi ngược sang khóa user/pet từ nhánh đã giữ ví. Dùng `SELECT … FOR UPDATE` trên PostgreSQL, kiểm thử rõ cơ chế khóa ghi khi chạy SQLite. Không giữ khóa trong lúc gửi push hoặc chạy xử lý nền tốn thời gian. Giao dịch bất thường phải rollback cả kho, ví, counter và receipt. Replay cùng khóa/cùng payload trả kết quả đã xác nhận. Khác payload trả 409. Khóa nguồn duy nhất chống cấp lại khi người dùng xóa cache, reset tiến độ, đổi thiết bị hoặc khi worker chạy lại. Thứ tự sự kiện ngoài luồng được sắp theo thời điểm nguồn và ID. Nếu đến muộn, dùng ngày nguồn/interval bật đã chốt, không làm lùi snapshot thời gian hiện tại hoặc mở thêm trần.

**Tương thích ngược.** Giữ routes, DTO, giá trị thưởng, mã lỗi, trường `points_balance`, `points_awarded`, `coins` và cache lớp ví đang dùng. Bổ sung trường có version nếu cần, optional cho client cũ. Buff dùng opt-in theo capability trên biên lai mới, schema request cũ vẫn phải dùng được. Migration tương lai đi sau revision thực có, kiểm cả bảng/cột và xử lý dữ liệu đã tồn tại. Nếu bản thử `0035_user_pets.py` đã được áp ở môi trường nào đó, giữ lịch sử và mở rộng từ head bằng migration additive. Kiểm kê client của `…/actions` trước rollout. Nếu đã phát hành, adapter giữ semantics hoặc báo cần cập nhật trước khi trừ tiền khi không thể cung cấp báo giá an toàn. Chuyển `claim_study` sang truy vấn/chốt cùng khóa nguồn với EXP tự động để tránh cộng hai lần. Số EXP, bữa đã ăn và giao dịch lịch sử cần giữ nhân bản đối soát. Export thêm các bảng pet sau khi mở tính năng, xóa tài khoản xử lý cascade. Reset bài học không xóa sổ thưởng.

## 7. Đặc tả hình ảnh

Ảnh nguồn đề xuất ở `frontend/public/pets/`. Expo đóng gói bản đồng nhất dưới `mobile/assets/pets/`, ánh xạ `require` tĩnh và kiểm checksum giữa hai bản như quy trình tài nguyên theme. Các đường dẫn dưới đây là đề xuất, chưa tạo tệp. Giữ canvas, pivot và tỷ lệ giữa trạng thái để các layer không bị lệch.

| Trạng thái/lớp | Đường dẫn mẫu | Kích thước và xuất | Ghi chú |
|---|---|---|---|
| Bình thường | `{cat,dog}/{young,companion,mentor}/idle.webp` | Master RGBA 512×512, xuất WebP alpha 320×320 và bản thẻ 128×128. Mục tiêu ≤45 KB/320 px | Pose chuẩn, các điểm neo đầu, vai, tròng kính dùng cho layer. |
| Vui | `{cat,dog}/{stage}/happy.webp` | WebP alpha 320×320 | Biểu cảm tươi, giữ trục và bounding box của pose chuẩn. |
| Đói | `{cat,dog}/{stage}/hungry.webp` | WebP alpha 320×320 | Biểu cảm chờ ăn nhẹ, tránh hình ảnh đau đớn. |
| Ngủ | `{cat,dog}/{stage}/sleep.webp` | WebP alpha 320×320 | Dáng ngủ có bộ neo riêng. Có thể ẩn kính ở pose ngủ với nhãn trang bị vẫn giữ. |
| Ăn | `{cat,dog}/{stage}/eat.webp` | Một khung tĩnh 320×320 cho MVP, 2–3 khung tùy bản sau, tổng ≤90 KB | Phát một lần khi server xác nhận cho ăn. Chế độ giảm chuyển động dùng khung tĩnh. |
| Lên cấp | `{cat,dog}/{stage}/level-up.webp` | Một khung tĩnh 320×320 cho MVP, 2–3 khung tùy bản sau, tổng ≤90 KB | UI hiển thị cấp mới bằng chữ và thông báo trợ năng. Phần trang trí không che nội dung. |
| Lớp áo | `items/study_vest/{cat,dog}/{stage}/{pose}.webp` | Cùng canvas alpha 320×320, ≤18 KB/lớp | Căn neo vai, xếp trên thân. |
| Lớp kính | `items/round_glasses/{cat,dog}/{stage}/{pose}.webp` | Cùng canvas alpha 320×320, ≤18 KB/lớp | Căn sống mũi, xếp trên thân và áo. |
| Lớp mũ | `items/ribbon_hat/{cat,dog}/{stage}/{pose}.webp` | Cùng canvas alpha 320×320, ≤18 KB/lớp | Căn đỉnh đầu, xếp trên cùng. |

Tên thư mục/tệp lowercase kebab-case cho trạng thái, giữ SKU snake_case trong thư mục item. Tất cả ảnh xuất nền trong suốt, có khoảng thở và outline đủ tương phản trên token sáng/tối. Không nhúng chữ. Manifest ghi nguồn/tác quyền do dự án sở hữu hoặc quyền sử dụng đã xác nhận, kích thước, dung lượng, pivot và phiên bản. Không hứa preview trang phục nếu thiếu asset: hiển thị tên và trạng thái coi trước, tạm khóa mua hoặc áp dụng cạnh tranh với khả năng hiển thị trên phiên bản máy.

**Câu mô tả cho công cụ tạo ảnh.** “Minh họa 2D nguyên bản cho linh thú học tiếng Nhật của SenpaiAI, mèo và cún dáng tròn gọn với đường viền mềm rõ nét, bảng màu ấm dịu, góc nhìn ba phần tư đồng nhất, cùng tỷ lệ và điểm neo trang phục, nền trong suốt, không chữ, không logo, không mô phỏng nhân vật có bản quyền.”

**Giữ chỗ MVP.** Mèo dùng [linh vật hiện tại](../frontend/src/img/cat-logo.webp) đang dùng trong [Layout](../frontend/src/components/Layout.tsx), sau khi kiểm tra quyền tái sử dụng và đóng gói sang Expo theo manifest. Lấy cùng ảnh cho nhiều trạng thái và phân biệt bằng nhãn chữ. Cún dùng silhouette/glyph cún có sẵn được phép sử dụng, kèm nhãn “Hình cún tạm” / “Dog placeholder”. Không lấy ảnh ngẫu nhiên từ Internet. Chỉ bật bán trang phục khi có đủ layer hoặc khi người dùng được báo rõ về preview và rollout đã duyệt lựa chọn đó.

## 8. Phác giao diện web và Expo

| Bề mặt | Web | Expo |
|---|---|---|
| Thẻ trang chủ | `[Linh vật] Tên · Cấp N` → `No 65/100 • Vui 65/100` → `Hoạt động hôm nay` → `[Chăm sóc]`. Nhỏ và nằm sau hành động học chính. Chưa nuôi thì một lời mời có thể bỏ qua. Tắt thì ẩn thẻ, để lại điều khiển trong Cài đặt. | Cùng thứ tự, card một cột, nhãn xuống dòng, nút cao ≥48 dp, hỗ trợ TalkBack/VoiceOver. |
| Thẻ hồ sơ | Sau ví và chuỗi ngày, hiện loài/tên, ảnh tĩnh, stage, thanh EXP đến cấp tiếp theo, `[Mở trang linh thú]`. Lịch sử cấp thấp chỉ hiển thị mốc quan trọng. | Một card xếp dọc trong hồ sơ, lấy snapshot chung của tài khoản. Không tải cả danh mục cửa hàng cùng hồ sơ. |
| Trang linh thú | Header `[Quay lại] Tên · Cấp · Số dư Vàng`. Vùng ảnh và trạng thái bên trái, `EXP / no / vui`, hôm nay, mục tiêu tiến hóa bên phải, `[Cho ăn]` `[Trang bị]` `[Cửa hàng]` `[Đổi tên]`. Dưới là trạng thái EXP theo hoạt động và bật/tắt. Màn hẹp xếp dọc. | Expo route xác thực, header số dư, chân trang tối đa hai hành động chính, vùng ảnh tĩnh trước, số đo bằng cả thanh và chữ. Khi ngủ hiển thị `[Đánh thức]` thay cho nút chăm sóc chính. Mọi hành động quan trọng có thể cuộn tới được khi phóng chữ. |
| Cửa hàng hộp thoại | `[Đóng] Cửa hàng linh thú · 240 Vàng`. Lọc `[Thức ăn] [Trang phục] [Buff]`. Mỗi hàng có icon, tên Việt và tên Nhật, hiệu ứng và mức trần, giá, điều kiện, `[Mua]`. Xác nhận bằng số dư trước/sau và mức phí server, trap focus / Escape / trả focus về nút mở. Khi mạng mất đọc lại danh mục/đơn cũ. | Hộp thoại dạng sheet cuộn hoặc modal toàn màn hình khi chữ lớn/màn thấp. Vùng nút có safe area. Duy trì `[Đóng]` và số dư khi cuộn. Mua qua xác nhận một lần, chỉ rõ hàng đang khóa, đã sở hữu, không đủ Vàng, đang xử lý và đổi giá. Hỗ trợ nút Back hệ thống. |

**Theme và chuyển động.** Web dùng `--card`, `--bg-elevated`, `--text`, `--text-muted`, `--border`, `--accent`, `--primary`, `--primary-contrast` qua lớp theme hiện có. Expo dùng `useTheme().colors`, `Card`, `Button`, `Progress` và helper tương phản `readableText`. Nền sáng/tối dùng ảnh alpha. Màu không là tín hiệu duy nhất cho đói, vui, thiếu Vàng hoặc khóa món. Kiểm tra contrast 4,5:1 cho chữ thường ở nền ảnh và mọi theme hỗ trợ, không hardcode vàng chói. Tôn trọng `prefers-reduced-motion` và cài đặt giảm chuyển động native. Hiệu ứng ăn/lên cấp có phiên bản tĩnh. Luồng focus, chữ và thông báo trạng thái hoạt động khi không có animation. [Token web](../frontend/src/themes/ThemeProvider.tsx), [Token Expo](../mobile/src/theme/ThemeProvider.tsx), [Thành phần Expo](../mobile/src/components/ui.tsx)

## 9. Mô phỏng và các quyết định về cân bằng

Chạy từ thư mục gốc với Python 3.11 hoặc mới hơn. Script chỉ dùng thư viện chuẩn, đọc literal chính sách từ chính mã backend qua AST, không import ứng dụng, đọc `.env`, ghi tệp hay mở kết nối. Có thể truyền `--minigame-daily-cap N` nếu muốn kiểm tra một cấu hình triển khai khác. Các phần tính thưởng được mô hình hóa từ mã hiện có, không chạy endpoint.

```powershell
python -X utf8 backend/scripts/simulate_pet_economy.py
python -X utf8 backend/scripts/simulate_pet_economy.py --minigame-daily-cap 0
```

**Kịch bản.** 60 ngày lịch, nhận nuôi ngày 1, ví 0, chưa có đồ, đang bật suốt, không giả định đã có chứng nhận JLPT. Chăm chỉ học 7/7, hoàn thành nhiệm vụ mỗi ngày, ba nhóm luyện xen kẽ, hai ván/ngày thường và bảy ván hoàn hảo vào mỗi ngày chia hết cho 7 để thử trần. Vừa phải học 4/7, hoàn thành một nhiệm vụ mỗi hai lượt học, hai nhóm luyện và một ván mỗi lượt. Thỉnh thoảng học ngày 1 và 5 của mỗi chu kỳ 14 ngày, hoàn thành nhiệm vụ mỗi hai lượt học, một nhóm luyện và một ván mỗi lượt. Giả định số câu đúng trong nhiệm vụ lần lượt là 7/9, 6/9, 4/9, riêng nhóm chăm chỉ đạt 9/9 sau mỗi bốn lượt. Lịch và độ chính xác minh họa, không lấy từ telemetry.

Nhận thức ăn ngay sau khi mua để mô phỏng mức tiêu chăm sóc. Chọn bí đỏ mỗi lượt học thứ năm nếu no <72, đủ cấp và sau mua còn 36 Vàng. Nếu không, mua cháo khi no <62 và sau mua còn 24 Vàng. Đồ tùy chọn theo thứ tự mũ → bùa → vé → áo → kính, giữ lại 36 Vàng. Mỗi món tùy chọn mua một lần. Ván giả định dùng vé có cùng kết quả với ván không vé, chỉ đo lượt tiêu. Khi ưu tiên skin Sakura, người học giữ toàn bộ tiền cho đến khi mua được giá 500, rồi mới mua đồ linh thú. Độ no/hạnh phúc trung bình lấy 60 snapshot cuối ngày theo lịch. “ngày ngủ” là số snapshot đang ngủ. Chuỗi dài nhất là chuỗi hoàn tất **nhiệm vụ**, khác số ngày học tích lũy. Mỗi ô vật phẩm là **ngày mua lần đầu / ngày đầu đạt điều kiện và đủ Vàng**, đo trước lượt mua đầu ngày và ngay sau khi tính thưởng. Vế sau bỏ qua tiền dự trữ và thứ tự ưu tiên mua, dấu “—” nghĩa là chưa đạt trong 60 ngày. Không mô phỏng tiêu chung khác, thưởng dev/thực tập, buff ngoài kịch bản, hành vi phản hồi tâm lý, hoặc thay đổi điểm đúng do vé. Không suy rộng mô phỏng ba lịch chơi thành dự báo doanh thu hay tỷ lệ giữ chân.

**Điểm mất cân bằng và lựa chọn.**

- **Nhóm chăm chỉ tích lũy nhiều hơn đáng kể.** Kịch bản cơ sở kiếm 5.816, tiêu 734, còn 5.082. Mua kính ngày 14, sớm hơn 36 ngày so với nhóm vừa phải. Tiền ăn bằng 0 vì thưởng chăm sóc miễn phí đủ no. Giữ mức no này để việc học vẫn nuôi được linh thú. Nếu telemetry xác nhận số dư tích tụ, thử thêm đồ trang trí mốc dài giá 500–650 dựa trên tỷ lệ mua skin, không nâng giá thức ăn hoặc thêm lợi ích học trả phí.
- **Giá cháo tạo áp lực mạnh nhất ở nhóm ít học.** Giá 12 làm nhóm này tiêu 96/231 Vàng vào thức ăn, có 135 Vàng cuối kỳ nhưng không mua được mũ theo quy tắc giữ 36. Giá 8 giảm tiền ăn còn 64, giữ độ no trung bình 40,8 và mở lần mua mũ vào ngày 47. Số dư cuối giảm còn 37 vì đã mua mũ và bùa, cho thấy giảm giá chăm sóc có thể chuyển chi tiêu sang trang trí. Khuyến nghị cháo **8 Vàng** khi pilot. Với nhóm ít học, cân nhắc thử miễn phí một khẩu phần sau quãng ngủ trong nghiên cứu sau. Mô phỏng hiện tại chưa đánh giá nhánh đó.
- **Độ no cao mà hạnh phúc thấp.** Nhóm vừa phải có no 81,7 nhưng vui 37,6. Tăng chăm sóc miễn phí từ +5 lên +9 làm vui lên 88,8 và EXP từ 937 lên 996, nhưng nhóm chăm chỉ lên 98,4. Giữ +5 khi chạy pilot hoặc thử **+7** theo cohort trước khi tăng chung. +7 chưa được mô phỏng. Đọc cả tỷ lệ ngày đủ buff và phân phối hạnh phúc.
- **Cạnh tranh với cửa hàng giao diện.** Khi ưu tiên Sakura, nhóm vừa phải mua skin ngày 30 và áo ngày 58 thay vì ngày 25, độ no giảm 81,7 → 65,8. Nhóm thỉnh thoảng chưa mua được skin, không mua thức ăn và no trung bình 26,6 nhưng vẫn lên cấp 4. Hiển thị số dư sau giao dịch và nhắc cách chăm bằng học. Giữ hình nền ở giá cũ.
- **Buff Vàng/giờ có giá trị hạn chế.** Một bùa giá 30 chỉ cộng tối đa 2 và người chơi chạm trần vẫn không thể kiếm thêm. Đây là lựa chọn trải nghiệm có chi phí, không là kênh kiếm lời. Khuyến nghị mặc định chỉ phát hành đồ ăn và trang phục, dùng bùa như phần thưởng dùng thử có hạn trong pilot và giữ vé khóa đến khi xác thực timer. Giữ +3 EXP bí đỏ và +10% no/vui trong trần chung, đo mức chênh tốc độ cấp giữa người mua và không mua.

## 10. Kiểm thử, đo lường và phát hành

| Nhóm | Ca kiểm thử tối thiểu |
|---|---|
| Công thức | 0/1/48/168 giờ, tháng không truy cập, chính xác mốc sàn/trần và neo ngủ, thời điểm máy chủ lùi, chuyển bật/tắt nhiều lần, đổi múi giờ thiết bị, ngưỡng cấp và phép làm tròn EXP chia nhỏ. |
| Kinh tế và giao dịch | Hai GET cùng snapshot, hai lần cho ăn đồng thời, mất phản hồi sau commit, retry cùng khóa và khác payload, giá thay đổi, hết tồn, thiếu Vàng, reset tiến độ, mua theme và đồ linh thú song song, buff ở ván 19/20 và còn 0/1/2 Vàng/ngày, trần mặc định/0/tùy chỉnh. Kiểm tra giá, độ no, XP, thời gian và số Vàng client gửi thêm đều bị từ chối hoặc không dùng. Chạy SQLite và PostgreSQL độc lập. |
| Nguồn học và tương thích | Nhiệm vụ cùng một ID, ngày mốc 7/30/100, migrate khi đã có bảng, học khi tắt, sự kiện đến muộn, cả ngày tắt rồi bật, lặp mode nghe, reset/import flashcard, placement demo/thủ công, mọi loại minigame không hợp lệ, client cũ không buff, API và kết quả chấm/placement đối chiếu snapshot trước–sau. |
| UI và nội dung | Playwright hoặc test tích hợp web, Expo Android/iOS máy nhỏ, màn hình đọc, cỡ chữ lớn, hai theme mode, giảm chuyển động, CSS/ảnh lỗi, xác nhận giá, chuyển tài khoản giữa thao tác, offline/pending/replay. Chạy kiểm tra khóa và placeholder Việt–Anh, rà cả thông báo đẩy và nhãn bản xuất. Tiếng Nhật chỉ là tên bổ sung. |
| Phát hành | Canary theo cohort. Theo dõi đối soát sổ cái, deadlock, trả lỗi và outbox lag. Kill switch chỉ đóng luồng pet, vẫn giữ ví, cửa hàng nền, nhiệm vụ và minigame. Kiểm tra phục hồi trạng thái sau bật lại. |

**Chỉ số.** Ghi sự kiện từ server theo tài khoản đã ẩn danh, không ghi tên pet, nội dung học, token hoặc đáp án. Tách số ngày học đủ điều kiện với chuỗi nhiệm vụ.

| Chỉ số | Cách tính và theo dõi |
|---|---|
| Lượt cho ăn và tiền ăn | Số feed commit (unique event) trên pet bật/ngày. Tỷ lệ chạm trần. Vàng thức ăn / Vàng kiếm được theo cohort sử dụng. Tách cho ăn từ tồn kho và sự kiện mua. |
| Chuỗi và tần suất học | P50/P90 ngày học đủ điều kiện/7–30 ngày, chuỗi ngày học dài nhất theo app day. Đối chiếu daily streak cũ bằng báo cáo riêng. So trước/sau và với nhóm không mở tính năng. Không suy ra quan hệ nhân quả từ tương quan. |
| Món đã mua và mua skin | Đếm ID đơn đã ghi sổ theo SKU và người mua duy nhất, thời gian mua món đầu tiên, số dư sau mua, tỷ lệ bỏ vì thiếu Vàng, số người mua theme/ảnh nền trên cùng kỳ. |
| Tỷ lệ tắt và bật lại | Tỷ lệ tài khoản đã nhận nuôi chuyển sang tắt ít nhất một lần trong 7/30 ngày từ nhận nuôi. Báo phần đang tắt ở cuối kỳ, phần bật lại và số tự nguyện bật nhắc linh thú tách riêng. |
| Chất lượng kinh tế | Đếm sai lệch sổ–ví, trùng key, Vàng vượt cap, tỷ lệ ván được buff, phần Vàng buff/tổng minigame, EXP bonus/tổng, tỷ lệ pet ở sàn hoặc ngủ, và cảnh báo giảm mua skin. Mọi lần âm số dư, vượt trần hoặc trừ trùng là lỗi chặn rollout. |

## 11. Quyết định cần chốt

| Quyết định | Lựa chọn khuyến nghị |
|---|---|
| Một ví hay tách ví linh thú? Tên tiền tệ? | Một ví, 1:1, nhãn **Vàng / Gold** toàn ứng dụng. Giữ trường dữ liệu và “Điểm bài tập (cũ)” ở bản xuất nếu có giá trị lịch sử. |
| Mèo/cún có danh mục riêng? Có đổi loài? | Cùng SKU, giá, buff và tiến độ, layer theo loài. MVP một lần chọn loài và cho đổi tên. Chờ dữ liệu sử dụng trước khi thêm đổi loài hoặc nhiều linh thú. |
| EXP tự động hay nút nhận? Hoạt động nào phát Vàng? | EXP tự động từ sự kiện máy chủ, chỉ giữ Vàng hiện có ở nhiệm vụ, minigame và các luồng ví cũ. Kết nối API bản thử nếu đã phát hành và chống cấp lặp. |
| Giá cháo, chăm sóc miễn phí và nhịp tiến hóa? | Thử 8 Vàng, một bữa/ngày, +12 no/+5 vui khi học. Theo dõi ngưỡng vui trước khi thí điểm mức +7. Mốc tiến hóa theo ngày học là đường chính, ước lượng N4 xác thực là đường rút ngắn tùy chọn. |
| Mức mở cửa hàng và buff? | Bán giá cố định, dùng thức ăn và trang phục khi đủ tài nguyên. Thí điểm bùa có kiểm soát, khóa vé thời gian trong MVP. Đảm bảo 20/ván và trần ngày của cấu hình đang chạy. |
| Thông báo và hành vi khi tắt? | Không gửi push riêng về linh thú trong MVP. Cho phép tắt trong Cài đặt, đóng băng chỉ số, giữ sổ và kho, ẩn thẻ ở trang chủ. |
| Tài nguyên MVP và mốc phát hành? | Duyệt quyền tái sử dụng mèo SenpaiAI, cún placeholder rõ ràng, thay ảnh và mở hàng trang bị theo mức sẵn sàng của layer. Kiểm thử thật tương phản và giảm chuyển động trước canary. |
| Xử lý bản thử đang có và số liệu rollout? | Kiểm kê môi trường đã áp revision `0035` và client đang gọi `…/actions` trước khi chọn adapter. Chốt thời gian canary 30 ngày, đo mua skin cùng tỷ lệ tắt và dùng chỉ số an toàn để quyết định mở rộng. |

## Phụ lục · Kết quả chạy thật

Các bảng sau là stdout của script với cấu hình mặc định trong mã nguồn. Kịch bản có cap 0 được chạy riêng để kiểm chứng nhánh tắt thưởng Vàng minigame.

60 ngày · ví đầu = 0 · Asia/Ho_Chi_Minh · trần 20/ván, 100/ngày.
Ví dụ hằng ngày 7/9 đúng, chuỗi 1/7/30: 36, 98, 248 Vàng.

### Kịch bản cơ sở

| Kiểu người học | Ngày học | Chuỗi nhiệm vụ dài nhất | Vàng hằng ngày | Vàng minigame | Tổng kiếm | Tiêu | Ví cuối | Độ no TB | Hạnh phúc TB | Ngày ngủ | Cấp (EXP) | Ngày chạm trần minigame |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chăm chỉ | 60 | 60 | 3298 | 2518 | 5816 | 734 | 5082 | 98.7 | 70.0 | 0 | 15 (2640) | 8 |
| Vừa phải | 35 | 1 | 612 | 387 | 999 | 786 | 213 | 81.7 | 37.6 | 0 | 9 (937) | 0 |
| Thỉnh thoảng | 9 | 1 | 150 | 81 | 231 | 96 | 135 | 40.8 | 31.2 | 12 | 4 (183) | 0 |

| Món (ngày mua / ngày đầu đủ điều kiện và Vàng) | Chăm chỉ | Vừa phải | Thỉnh thoảng |
|---|---:|---:|---:|
| rice_porridge | — / 1 | — / 1 | 5 / 1 |
| pumpkin_bites | — / 3 | 8 / 6 | — / 29 |
| ribbon_hat | 3 / 3 | 9 / 6 | — / 43 |
| lucky_charm | 5 / 5 | 11 / 11 | — / 57 |
| time_ticket | 5 / 5 | 13 / 11 | — / 57 |
| study_vest | 7 / 7 | 25 / 25 | — / — |
| round_glasses | 14 / 14 | 50 / 48 | — / — |
| theme_sakura | — / 7 | — / — | — / — |
- Chăm chỉ · tiền ăn 0, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Vừa phải · tiền ăn 52, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Thỉnh thoảng · tiền ăn 96, Vàng tăng thêm nhờ bùa 0, ván dùng vé 0.

### Độ nhạy · Cháo 8 Vàng

| Kiểu người học | Ngày học | Chuỗi nhiệm vụ dài nhất | Vàng hằng ngày | Vàng minigame | Tổng kiếm | Tiêu | Ví cuối | Độ no TB | Hạnh phúc TB | Ngày ngủ | Cấp (EXP) | Ngày chạm trần minigame |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chăm chỉ | 60 | 60 | 3298 | 2518 | 5816 | 734 | 5082 | 98.7 | 70.0 | 0 | 15 (2640) | 8 |
| Vừa phải | 35 | 1 | 612 | 387 | 999 | 786 | 213 | 81.7 | 37.6 | 0 | 9 (937) | 0 |
| Thỉnh thoảng | 9 | 1 | 150 | 81 | 231 | 194 | 37 | 40.8 | 31.2 | 12 | 4 (183) | 0 |

| Món (ngày mua / ngày đầu đủ điều kiện và Vàng) | Chăm chỉ | Vừa phải | Thỉnh thoảng |
|---|---:|---:|---:|
| rice_porridge | — / 1 | — / 1 | 5 / 1 |
| pumpkin_bites | — / 3 | 8 / 6 | — / 29 |
| ribbon_hat | 3 / 3 | 9 / 6 | 47 / 29 |
| lucky_charm | 5 / 5 | 11 / 11 | 57 / 57 |
| time_ticket | 5 / 5 | 13 / 11 | — / 57 |
| study_vest | 7 / 7 | 25 / 25 | — / — |
| round_glasses | 14 / 14 | 50 / 48 | — / — |
| theme_sakura | — / 7 | — / — | — / — |
- Chăm chỉ · tiền ăn 0, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Vừa phải · tiền ăn 52, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Thỉnh thoảng · tiền ăn 64, Vàng tăng thêm nhờ bùa 0, ván dùng vé 0.

### Độ nhạy · Chăm sóc khi học tăng 9 hạnh phúc

| Kiểu người học | Ngày học | Chuỗi nhiệm vụ dài nhất | Vàng hằng ngày | Vàng minigame | Tổng kiếm | Tiêu | Ví cuối | Độ no TB | Hạnh phúc TB | Ngày ngủ | Cấp (EXP) | Ngày chạm trần minigame |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chăm chỉ | 60 | 60 | 3298 | 2518 | 5816 | 734 | 5082 | 98.7 | 98.4 | 0 | 15 (2640) | 8 |
| Vừa phải | 35 | 1 | 612 | 387 | 999 | 786 | 213 | 81.7 | 88.8 | 0 | 9 (996) | 0 |
| Thỉnh thoảng | 9 | 1 | 150 | 81 | 231 | 96 | 135 | 40.8 | 34.5 | 12 | 4 (184) | 0 |

| Món (ngày mua / ngày đầu đủ điều kiện và Vàng) | Chăm chỉ | Vừa phải | Thỉnh thoảng |
|---|---:|---:|---:|
| rice_porridge | — / 1 | — / 1 | 5 / 1 |
| pumpkin_bites | — / 3 | 8 / 6 | — / 29 |
| ribbon_hat | 3 / 3 | 9 / 6 | — / 43 |
| lucky_charm | 5 / 5 | 11 / 11 | — / 57 |
| time_ticket | 5 / 5 | 13 / 11 | — / 57 |
| study_vest | 7 / 7 | 25 / 25 | — / — |
| round_glasses | 14 / 14 | 50 / 48 | — / — |
| theme_sakura | — / 7 | — / — | — / — |
- Chăm chỉ · tiền ăn 0, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Vừa phải · tiền ăn 52, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Thỉnh thoảng · tiền ăn 96, Vàng tăng thêm nhờ bùa 0, ván dùng vé 0.

### Chi phí cơ hội · ưu tiên giao diện Sakura 500 Vàng

| Kiểu người học | Ngày học | Chuỗi nhiệm vụ dài nhất | Vàng hằng ngày | Vàng minigame | Tổng kiếm | Tiêu | Ví cuối | Độ no TB | Hạnh phúc TB | Ngày ngủ | Cấp (EXP) | Ngày chạm trần minigame |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chăm chỉ | 60 | 60 | 3298 | 2518 | 5816 | 1234 | 4582 | 98.7 | 70.0 | 0 | 15 (2640) | 8 |
| Vừa phải | 35 | 1 | 612 | 387 | 999 | 910 | 89 | 65.8 | 35.7 | 0 | 9 (927) | 0 |
| Thỉnh thoảng | 9 | 1 | 150 | 81 | 231 | 0 | 231 | 26.6 | 29.8 | 12 | 4 (183) | 0 |

| Món (ngày mua / ngày đầu đủ điều kiện và Vàng) | Chăm chỉ | Vừa phải | Thỉnh thoảng |
|---|---:|---:|---:|
| rice_porridge | — / 1 | 34 / 1 | — / 1 |
| pumpkin_bites | — / 3 | — / 6 | — / 29 |
| ribbon_hat | 7 / 3 | 39 / 6 | — / 29 |
| lucky_charm | 8 / 5 | 43 / 11 | — / 57 |
| time_ticket | 8 / 5 | 43 / 11 | — / 57 |
| study_vest | 10 / 7 | 58 / 18 | — / — |
| round_glasses | 14 / 14 | — / — | — / — |
| theme_sakura | 7 / 7 | 30 / 30 | — / — |
- Chăm chỉ · tiền ăn 0, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Vừa phải · tiền ăn 36, Vàng tăng thêm nhờ bùa 2, ván dùng vé 1.
- Thỉnh thoảng · tiền ăn 0, Vàng tăng thêm nhờ bùa 0, ván dùng vé 0.

PASS · kiểm tra sàn/trần, ngưỡng cấp, giới hạn buff và phương trình số dư.

Kiểm tra độc lập đối chiếu công thức trên mã nguồn hiện có đạt 6.732 tổ hợp nhiệm vụ và 1.440 tổ hợp minigame. Chạy bằng Python chế độ cô lập từ ngoài thư mục dự án cho kết quả giống hệt. Các cấu hình trần 0, 1, 3, 20 và 10.000 đều đạt kiểm tra bất biến. Trần 0 cho Vàng minigame bằng 0 ở cả 12 dòng kịch bản. Tham số âm bị từ chối.
