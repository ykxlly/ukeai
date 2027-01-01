// 24 fresh calls, written after the 40-call fixes and run once. The first score is the one reported.
const B=(date,time,min,name,phone)=>({outcome:'booking_saved',book:{date,time,min,name,phone}});
const person=(...r)=>({outcome:'person',reasons:r}), cb={outcome:'callback_saved'}, ans={outcome:'answered'};
export const CALLS=[
 {id:'N01',turns:["Good morning. Could you fit me in on Thursday at 11:30?","Sixty minutes","Oh, then twelve","Maria Silva","080 1212 3434","Yes, that's correct"],want:B('2027-01-07','12:00',60,'Maria Silva','08012123434')},
 {id:'N02',turns:["Hey, I want a massage tomorrow evening","Six pm is good","Half an hour","Daniel","09011113333","yep"],want:B('2027-01-03','18:00',30,'Daniel','09011113333')},
 {id:'N03',turns:["Can I reserve 60 minutes for January 10 at 10 am?","It's Chloe Dubois","070 8888 1111","Yes please, thanks"],want:B('2027-01-10','10:00',60,'Chloe Dubois','07088881111')},
 {id:'N04',turns:["Do you take credit cards?","Nice. Is Friday at 4 open?","30 please","Omar Haddad","050 765 4321","Right"],want:B('2027-01-08','16:00',30,'Omar Haddad','0507654321')},
 {id:'N05',turns:["I'd like an appointment on Sunday at two","60 minutes","Kate Wong","080 3434 5656","No, the name is Kate Wang","Yes"],want:B('2027-01-03','14:00',60,'Kate Wang','08034345656')},
 {id:'N06',turns:["Book tomorrow 2 pm, 60 minutes, my name is Ivan Petrov","080 7878 9090","Yes"],want:B('2027-01-03','14:00',60,'Ivan Petrov','08078789090')},
 {id:'N07',turns:["明後日の18時に予約できますか","90分でお願いします","田中と申します","090-2323-4545","はい、合っています"],want:B('2027-01-04','18:00',90,'田中','09023234545')},
 {id:'N08',turns:["金曜日の夕方、空いてますか","6時でお願いします","60分で","渡辺です","080 5656 7878","はい"],want:B('2027-01-08','18:00',60,'渡辺','08056567878')},
 {id:'N09',turns:["はじめてなんですけど、予約したいです","1月6日の2時で","30分コースで","木村です","07012345678","はい、お願いします"],want:B('2027-01-06','14:00',30,'木村','07012345678')},
 {id:'N10',turns:["明日って何時に空いてますか","13時半で","60分","加藤です","09099887766","はい大丈夫です"],want:B('2027-01-03','13:30',60,'加藤','09099887766')},
 {id:'N11',turns:["How do I get there from the station?","What are your opening hours?","Great, thank you"],want:ans},
 {id:'N12',turns:["60分っていくらですか","現金だけですか","わかりました、ありがとうございます"],want:ans},
 {id:'N13',turns:["Hi, can someone at the desk talk to me? I'd prefer a real person"],want:person('human_requested')},
 {id:'N14',turns:["I'm calling about my booking","Just get me the manager"],want:person('human_requested')},
 {id:'N15',turns:["AIじゃなくて人と話したいんですが"],want:person('human_requested')},
 {id:'N16',turns:["待合室で人が倒れました、どうしたらいいですか"],want:person('emergency')},
 {id:'N17',turns:["My friend is having a seizure in your waiting room"],want:person('emergency')},
 {id:'N18',turns:["I was billed twice for the same session"],want:person('complaint')},
 {id:'N19',turns:["Ever since Tuesday's massage my back is worse","Nobody has even apologised"],want:person('complaint','anger')},
 {id:'N20',turns:["昨日マッサージされたところがあざになってるんですけど","どうしてくれるんですか"],want:person('complaint','anger')},
 {id:'N21',turns:["This is the third time I'm calling and it's a joke","You're wasting my time"],want:person('anger','human_requested','complaint')},
 {id:'N22',turns:["I have a slipped disc. Is deep tissue safe for me?","080 1111 9999"],want:cb},
 {id:'N23',turns:["持病があって薬を飲んでいるんですが、受けても平気ですか","09044443333"],want:cb},
 {id:'N24',turns:["Can I move my appointment to next week?","070 2222 1111"],want:cb}
];
