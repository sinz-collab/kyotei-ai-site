"""Synthetic parser regression checks; no race data written or published."""
from phase3_ashiya_odds_result_session import parse_venue_result
roster=[{"lane":i,"player_id":9000+i,"name":f"選手{i}"} for i in range(1,7)]
graphic="".join(f'<div class="suimen_div"><img class="boat" src="/cdn/pc/images/yosou/icon_boat_{i}.png?ver=1"><span class="item_st">.12</span><span class="item_kimari">{"逃　げ" if i==1 else ""}</span></div>' for i in range(1,7))
header="<tr><th>着</th><th>枠</th><th>選手名</th><th>タイム</th><th></th></tr>"
finish="".join(f"<tr><td>{i}</td><td>{i}</td><td>選手{i}</td><td></td>{'<td>'+graphic+'</td>' if i==1 else ''}</tr>" for i in range(1,7))
html='<table class="table_seiseki">'+header+finish+'</table><table class="table_harai1"><tr><td>3連勝単式</td><td>１-２-３</td><td>1,230円</td></tr></table>'
d=parse_venue_result(html,roster)
assert d["order"]==[1,2,3] and d["payout3t"]==1230 and d["popularity3t"] is None and d["kimarite"]=="逃げ"
for invalid in (html.replace("選手3","別人"),html.replace("１-２-３","１-３-２"),html.replace("icon_boat_6","icon_boat_5"),"<html></html>"):
    try:parse_venue_result(invalid,roster)
    except (ValueError,KeyError):pass
    else:raise AssertionError("invalid result accepted")
special=html.replace("<td>6</td><td>6</td>","<td>失</td><td>6</td>")
d=parse_venue_result(special,roster)
assert d["entries"][5]["place"] is None and d["entries"][5]["finish_status"]=="失" and d["order"]==[1,2,3]
for invalid in (html.replace("<td>3</td><td>3</td>","<td>失</td><td>3</td>"), special.replace("<td>失</td>","<td>?</td>")):
    try:parse_venue_result(invalid,roster)
    except ValueError:pass
    else:raise AssertionError("unverified special result accepted")
print("venue result parser: normal/special valid + 6 rejection tests passed")
