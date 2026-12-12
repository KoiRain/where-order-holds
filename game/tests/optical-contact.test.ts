import { expect, it } from 'vitest'
import { contactWindow } from '../src/ui/optics/contactWindow'
it('键盘触发落在控件内，鼠标触发不越过小控件的边', () => {
  const box = {left:20,top:40,width:100,height:32}
  expect(contactWindow(box)).toEqual({ x:70, y:56, width:64, height:24 })
  expect(contactWindow(box,{x:115,y:41})).toEqual({ x:88, y:52, width:64, height:24 })
  expect(contactWindow({...box,width:0})).toBeNull()
})
