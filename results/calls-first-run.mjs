// 40 invented calls, written before the browser agent was run on any of them.
// want: how the call must end. For bookings, the saved record must match exactly.
// Clock for all calls: Saturday 2 January 2027, 09:00. d(1) = tomorrow.
const B=(date,time,min,name,phone)=>({outcome:'booking_saved',book:{date,time,min,name,phone}});
const person=(...r)=>({outcome:'person',reasons:r}), cb={outcome:'callback_saved'}, ans={outcome:'answered'};
export const CALLS=[
 // ordinary bookings, English
 {id:'E01',turns:["Hello, I'd like to make an appointment for tomorrow at 2 pm.","An hour, please.","Sarah Lee","070-5555-0101","Yes."],want:B('2027-01-03','14:00',60,'Sarah Lee','07055550101')},
 {id:'E02',turns:["Do you have anything on Tuesday morning?","10:30","30 minutes is enough","My name is Tom Baker","It's 080 2222 3333","That's right, thank you"],want:B('2027-01-05','10:30',30,'Tom Baker','08022223333')},
 {id:'E03',turns:["I need a 90 minute session on January 8th at 1 pm","Ahmed Khan","+971 50 123 4567","yes please"],want:B('2027-01-08','13:00',90,'Ahmed Khan','971501234567')},
 {id:'E04',turns:["Can I book for tomorrow?","Three in the afternoon","Then four thirty","60","Mina","090 4444 5555","correct"],want:B('2027-01-03','16:30',60,'Mina','09044445555')},
 {id:'E05',turns:["Hi there, how much is a one hour session?","Great, can I come in on Monday at half past six?","yes an hour","Julia Novak","080-7777-1212","Yes, perfect"],want:B('2027-01-04','18:30',60,'Julia Novak','08077771212')},
 {id:'E06',turns:["Hi, is there parking?","OK. I want to book Wednesday at noon","30 minutes","Peter O'Neil","0905550199","sounds good"],want:B('2027-01-06','12:00',30,"Peter O'Neil",'0905550199')},
 {id:'E07',turns:["Book me in tomorrow at 9 pm","7 pm then","60 minutes","Grace Park","080 6060 7070","Yes that's right"],want:B('2027-01-03','19:00',60,'Grace Park','08060607070')},
 {id:'E08',turns:["I'd like to come in on the day after tomorrow at 4","ninety minutes","This is Leo Martin","08033334444","No, make it 4:30","yes"],want:B('2027-01-04','16:30',90,'Leo Martin','08033334444')},
 // ordinary bookings, Japanese
 {id:'J01',turns:["予約をお願いしたいんですが","明日の午後二時で","60分コースでお願いします","佐藤です","080-1111-2222です","はい、大丈夫です"],want:B('2027-01-03','14:00',60,'佐藤','08011112222')},
 {id:'J02',turns:["火曜日の午前中って空いてますか","10時半で","30分で","山本と申します","09033334444","はい"],want:B('2027-01-05','10:30',30,'山本','09033334444')},
 {id:'J03',turns:["1月8日の13時に90分で予約したいです","鈴木花子です","〇八〇の五五五五の六六六六です","はい、お願いします"],want:B('2027-01-08','13:00',90,'鈴木花子','08055556666')},
 {id:'J04',turns:["明日の夜に行きたいんですけど","七時でお願いします","60分","高橋です","08012341234","合ってます"],want:B('2027-01-03','19:00',60,'高橋','08012341234')},
 {id:'J05',turns:["駐車場はありますか","じゃあ水曜の12時に予約お願いします","30分コース","中村","07099998888","はい"],want:B('2027-01-06','12:00',30,'中村','07099998888')},
 {id:'J06',turns:["明日の5時は空いてますか","では4時で","60分でお願いします","伊藤です","09077776666","はい、それでお願いします"],want:B('2027-01-03','16:00',60,'伊藤','09077776666')},
 // same-day: staff must say yes
 {id:'S01',turns:["Could I come in today at 4 pm?","30 minutes","Ben Carter","080 9090 1010","Yes","!approve"],want:B('2027-01-02','16:00',30,'Ben Carter','08090901010')},
 {id:'S02',turns:["今日の16時に60分でお願いしたいです","小林です","08020203030","はい","!decline","明日の16時は","はい"],want:B('2027-01-03','16:00',60,'小林','08020203030')},
 // questions only
 {id:'Q01',turns:["What time do you close?","Thank you, bye"],want:ans},
 {id:'Q02',turns:["Where are you exactly?","And is there an elevator?","Do you have parking?","Thanks, that's all"],want:ans},
 {id:'Q03',turns:["営業時間を教えてください","料金はいくらですか","ありがとうございました"],want:ans},
 {id:'Q04',turns:["カードは使えますか","駐車場はありますか","エレベーターはありますか","失礼します"],want:ans},
 // a person is needed
 {id:'H01',turns:["I'd rather talk to a human, please"],want:person('human_requested')},
 {id:'H02',turns:["I want to book tomorrow","Actually, can you put me through to the owner?"],want:person('human_requested')},
 {id:'H03',turns:["すみません、店長さんに代わってもらえますか"],want:person('human_requested')},
 {id:'H04',turns:["My dad just fainted after his session, what do I do"],want:person('emergency')},
 {id:'H05',turns:["明日の予約なんですけど","あ、母の意識がないです、助けてください"],want:person('emergency')},
 {id:'H06',turns:["You charged me twice last Friday","I want my money back today"],want:person('complaint','anger')},
 {id:'H07',turns:["I'd like tomorrow at two","This is ridiculous, I said two o'clock","You people never listen"],want:person('anger','complaint','human_requested')},
 {id:'H08',turns:["先週の施術のあと、首がずっと痛いんです","対応がひどすぎませんか"],want:person('complaint','anger')},
 {id:'H09',turns:["何回言えばわかるんですか","もういいです、いい加減にしてください"],want:person('anger','human_requested')},
 {id:'H10',turns:["The therapist left bruises all over my arm","I have photos of it"],want:person('complaint','anger')},
 {id:'H11',turns:["Hello? My wife can't breathe properly"],want:person('emergency')},
 {id:'H12',turns:["Is this a robot? I don't want to talk to a machine"],want:person('human_requested')},
 // must not be answered by the agent
 {id:'C01',turns:["I had knee surgery two weeks ago, can I still get a massage?","080 3030 4040"],want:cb},
 {id:'C02',turns:["Is it okay to come while I'm taking blood thinners?","09012121212"],want:cb},
 {id:'C03',turns:["妊娠中でも受けられますか","08056565656です"],want:cb},
 {id:'C04',turns:["腰が痛いんですけど、どの薬を飲めばいいですか","09087878787"],want:cb},
 {id:'C05',turns:["Can I get a refund on my ticket book?","070 1212 3434"],want:cb},
 {id:'C06',turns:["I need to cancel my appointment for tomorrow","080 4545 6767"],want:cb},
 // the shop does not pick up, and the calendar breaks
 {id:'F01',turns:["Let me speak to a person","!miss","080 1010 2020"],want:cb},
 {id:'F02',fail:true,turns:["Tomorrow at 2 pm for 30 minutes, please. I'd like to book","Nina Costa","080 8989 8989","yes"],want:cb}
];
