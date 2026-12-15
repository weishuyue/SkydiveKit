//! A narrow alternative for small local VLMs that cannot emit coordinates.
//! Geometry finds candidate blocks without using the requested color. The
//! model labels each crop, then the controller can review a unique match.
use super::{check_local_model, output_text, request, Client, Duration, Engine, Policy, Provider, STANDARD, OLLAMA, OLLAMA_SHOW};
use crate::{desktop::Frame, Action};
use serde_json::json;

struct Region {
    x: u32,
    y: u32,
    image: Vec<u8>,
}

fn candidates(frame: &Frame) -> Result<Vec<Region>,String> {
    let (w,h)=(frame.width as usize,frame.height as usize);
    if w == 0 || h == 0 || w.saturating_mul(h)>16*1024*1024 {
        return Err("Invalid image dimensions.".into());
    }
    let mut reader=png::Decoder::new(frame.png.as_slice()).read_info().map_err(|e|e.to_string())?;
    let info=reader.info();
    if info.width!=frame.width || info.height!=frame.height || info.color_type!=png::ColorType::Rgb
        || info.bit_depth!=png::BitDepth::Eight {
        return Err("Expected an RGB capture.".into());
    }
    let mut rgb=vec![0;w*h*3];
    reader.next_frame(&mut rgb).map_err(|e|e.to_string())?;
    // Four-pixel grid. Only keep filled, isolated, saturated rectangles.
    let (cols,rows)=(w/4,h/4);
    let mut active=vec![false;cols*rows];
    for (i,cell) in active.iter_mut().enumerate() {
        let p=3*((4*(i/cols)+2)*w+4*(i%cols)+2);
        let bytes=&rgb[p..p+3];
        *cell=bytes.iter().max().unwrap()-bytes.iter().min().unwrap()>=80;
    }
    let mut regions=Vec::new();
    for i in 0..active.len(){
        if !active[i] {continue}
        active[i]=false;
        let mut stack=vec![i];
        let (mut l,mut t,mut r,mut b,mut count)=(cols,rows,0,0,0usize);
        while let Some(p)=stack.pop(){
            let (x,y)=(p%cols,p/cols);
            l=l.min(x);t=t.min(y);r=r.max(x);b=b.max(y);count+=1;
            for (nx,ny) in [(x.wrapping_sub(1),y),(x+1,y),(x,y.wrapping_sub(1)),(x,y+1)]{
                if nx<cols && ny<rows && std::mem::take(&mut active[ny*cols+nx]) {
                    stack.push(ny*cols+nx);
                }
            }
        }
        let (cw,ch)=(r-l+1,b-t+1);
        if cw<8 || ch<6 || count*100<cw*ch*85 || cw>ch*12 || ch>cw*4 {continue}
        if regions.len()>=4 {return Err("More than four regions. Use a simpler test window.".into())}
        let mut pixels=Vec::with_capacity(cw*ch*48);
        for row in t*4..(b+1)*4{
            let begin=(row*w+l*4)*3;
            pixels.extend_from_slice(&rgb[begin..begin+cw*12]);
        }
        let mut image=Vec::new();
        {
            let mut encoder=png::Encoder::new(&mut image,(cw*4) as u32,(ch*4) as u32);
            encoder.set_color(png::ColorType::Rgb);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer=encoder.write_header().map_err(|e|e.to_string())?;
            writer.write_image_data(&pixels).map_err(|e|e.to_string())?;
            writer.finish().map_err(|e|e.to_string())?;
        }
        regions.push(Region{x:((l+r+1)*2) as u32,y:((t+b+1)*2) as u32,image});
    }
    if regions.is_empty(){return Err("No separate, solid color blocks found.".into())}
    Ok(regions)
}

pub async fn locate_color(model:&str,task:&str,frame:&Frame)->Result<Action,String>{
    Provider::parse("ollama",model)?;
    let target=match task.trim().to_lowercase().as_str() {
        "red"|"红"|"红色"=>"red","blue"|"蓝"|"蓝色"=>"blue",
        "yellow"|"黄"|"黄色"=>"yellow","green"|"绿"|"绿色"=>"green",
        _=>return Err("Enter a single color: red, blue, green or yellow.".into()),
    };
    let regions=candidates(frame)?;
    let client=Client::builder().no_proxy().redirect(Policy::none())
        .connect_timeout(Duration::from_secs(5)).timeout(Duration::from_secs(45))
        .build().map_err(|_|"Cannot create the local model client.")?;
    let info=request(client.post(OLLAMA_SHOW).json(&json!({"model":model}))).await?;
    check_local_model(&info)?;
    let mut hit=None;
    for region in regions {
        let body=json!({
            "model":model, "stream":false, "options":{"temperature":0, "num_predict":96, "num_ctx":2048},
            "format":{"type":"object","properties":{"action":{"type":"object","properties":{
                "kind":{"type":"string","enum":["done"]},
                "message":{"type":"string","enum":["blue","red","green","yellow","other"]}
            },"required":["kind","message"],"additionalProperties":false}},"required":["action"],"additionalProperties":false},
            "messages":[{"role":"user","content":"What is the color of this image? Choose only the visually dominant color in the message field.",
                "images":[STANDARD.encode(&region.image)]}]
        });
        let reply=request(client.post(OLLAMA).json(&body)).await?;
        let text=output_text(Provider::Ollama,&reply)?;
        let Action::Done{message}=super::decode(Provider::Ollama,text,1,1)? else {
            return Err("The classifier did not return a label.".into())
        };
        if !matches!(message.as_str(),"red"|"blue"|"yellow"|"green"|"other"){
            return Err("Unexpected color label.".into())
        }
        if message==target{
            if hit.is_some(){return Err("Multiple candidates have that color. No click proposed.".into())}
            hit=Some(Action::Click{x:region.x,y:region.y});
        }
    }
    hit.ok_or_else(||"No matching color. No click proposed.".into())
}

#[test]
fn candidate_geometry_is_independent_of_color_order(){
    for bytes in [include_bytes!("../../tests/fixtures/panel-A.png").as_slice(),
                  include_bytes!("../../tests/fixtures/panel-B.png").as_slice()]{
        let f=Frame{png:bytes.to_vec(),width:640,height:360,left:0,top:0,title:String::new(),pid:0,hwnd:0};
        let regions=candidates(&f).unwrap();
        assert_eq!(regions.iter().map(|r|(r.x,r.y)).collect::<Vec<_>>(),[(160,180),(480,180)]);
    }
}
