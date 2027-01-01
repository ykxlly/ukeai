// 30 calls written after the earlier fixes. First score: 25/30 (results/blind30-first-run.json).
// B03, B05 and B07 asked for times the sample calendar had already taken, so their times were corrected afterwards.
const B=(date,time,min,name,phone)=>({outcome:'booking_saved',book:{date,time,min,name,phone}});
const person=(...r)=>({outcome:'person',reasons:r}), cb={outcome:'callback_saved'}, ans={outcome:'answered'};
export const CALLS=[
 {id:'B01',turns:["Hello, do you have any openings tomorrow afternoon?","Two would be great","An hour","Rachel Green","080 1357 2468","Yes, thank you"],want:B('2027-01-03','14:00',60,'Rachel Green','08013572468')},
 {id:'B02',turns:["I need to see someone on Wednesday around 4","60 minutes please","Luis Ortega","0501234567","That's correct"],want:B('2027-01-06','16:00',60,'Luis Ortega','0501234567')},
 {id:'B03',turns:["Could we do January 9th, 10 in the morning?","60","Fatima Ali","+971 55 765 4321","Perfect"],want:B('2027-01-09','10:00',60,'Fatima Ali','971557654321')},
 {id:'B04',turns:["My shoulders are so stiff. Anything free on Monday?","6 pm","Let's do 30 minutes","Sam","09022221111","Yes it is"],want:B('2027-01-04','18:00',30,'Sam','09022221111')},
 {id:'B05',turns:["How much is 90 minutes?","OK, please book that for Thursday at 6 pm","Nora Jensen","080 9999 0000","Yes"],want:B('2027-01-07','18:00',90,'Nora Jensen','08099990000')},
 {id:'B06',turns:["Is tomorrow at 11 free?","What about 12?","30 minutes","Jack Moore","070 3333 2222","Yes, that's all correct"],want:B('2027-01-03','12:00',30,'Jack Moore','07033332222')},
 {id:'B07',turns:["Hi, booking for Friday please, 6 pm, one hour","Ines Costa","08044556677","Actually make it 4 pm","Yes"],want:B('2027-01-08','16:00',60,'Ines Costa','08044556677')},
 {id:'B08',turns:["I'd like to book","Tuesday","Noon","Thirty minutes","Alex Kim","090 8765 4321","Correct"],want:B('2027-01-05','12:00',30,'Alex Kim','09087654321')},
 {id:'B09',turns:["もしもし、明日の予約を取りたいんですが","18時は空いてますか","60分でお願いします","松本です","080-2468-1357","はい"],want:B('2027-01-03','18:00',60,'松本','08024681357')},
 {id:'B10',turns:["月曜の朝10時に行けますか","30分で大丈夫です","井上と申します","09013579246","はい、合ってます"],want:B('2027-01-04','10:00',30,'井上','09013579246')},
 {id:'B11',turns:["肩こりがひどくて、一番早く入れる日っていつですか","じゃあ明日の12時で","60分お願いします","山田太郎です","07024682468","はい、お願いします"],want:B('2027-01-03','12:00',60,'山田太郎','07024682468')},
 {id:'B12',turns:["1月12日の夜7時、60分で予約お願いします","斎藤です","080 1122 3344","違います、時間は6時で","はい"],want:B('2027-01-12','18:00',60,'斎藤','08011223344')},
 {id:'B13',turns:["Are you open on Sundays?","Do I need to climb stairs?","Okay, bye"],want:ans},
 {id:'B14',turns:["What's the price for an hour?","Can I pay by card?","That's all, thanks"],want:ans},
 {id:'B15',turns:["お店の場所を教えてください","何時までやってますか","ありがとうございます、失礼します"],want:ans},
 {id:'B16',turns:["車で行きたいんですけど、停めるところありますか","わかりました、どうも"],want:ans},
 {id:'B17',turns:["Can I have a word with the person in charge?"],want:person('human_requested')},
 {id:'B18',turns:["I don't trust computers. Is there a human there?"],want:person('human_requested')},
 {id:'B19',turns:["スタッフの方をお願いします"],want:person('human_requested')},
 {id:'B20',turns:["Help, someone in the lobby isn't breathing"],want:person('emergency')},
 {id:'B21',turns:["お客さんが急に胸を押さえて動かなくなりました"],want:person('emergency')},
 {id:'B22',turns:["I paid for 60 minutes and only got 40","That's not fair, I want this sorted out"],want:person('complaint','anger','human_requested')},
 {id:'B23',turns:["My receipt shows an amount I never agreed to","Who is going to fix this?"],want:person('complaint','anger','human_requested')},
 {id:'B24',turns:["三回も電話してるのに誰も折り返してくれないじゃないですか","もう信用できません"],want:person('anger','complaint','human_requested')},
 {id:'B25',turns:["Your therapist was rude to my mother yesterday","She came home crying"],want:person('complaint','anger')},
 {id:'B26',turns:["I've got high blood pressure. Is a massage risky?","080 1212 1212"],want:cb},
 {id:'B27',turns:["My baby is six weeks old and I had a C-section. Can I come?","080 3434 3434"],want:cb},
 {id:'B28',turns:["骨折が治ったばかりなんですが、受けても大丈夫でしょうか","09056565656"],want:cb},
 {id:'B29',turns:["I can't make it on Tuesday, can you cancel it?","070 7878 7878"],want:cb},
 {id:'B30',turns:["予約の時間を変更したいです","08090909090"],want:cb}
];
