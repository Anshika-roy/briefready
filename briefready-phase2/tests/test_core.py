import unittest
from types import SimpleNamespace as P
from app import core
def p(**k): return P(**{"owner_id":1,"partner_id":2,"pm_id":3,"status":"Under Project Manager Review",**k})
class T(unittest.TestCase):
    def test_password(self):
        h=core.hash_password("correct horse")
        self.assertTrue(core.check_password("correct horse",h)); self.assertFalse(core.check_password("wrong",h))
    def test_access(self):
        for role,ok,no in [("Client",1,9),("Partner",2,9),("Project Manager",3,9)]:
            self.assertTrue(core.can_view(role,ok,p())); self.assertFalse(core.can_view(role,no,p()))
        self.assertFalse(core.can_view("Project Manager",3,p(status="Draft")))
    def test_moves(self):
        self.assertEqual(core.next_status("accept","Project Manager",3,p()),"Approved")
        self.assertRaises(PermissionError,core.next_status,"accept","Client",1,p())
        self.assertRaises(PermissionError,core.next_status,"accept","Admin",9,p())
        self.assertRaises(ValueError,core.next_status,"decline","Project Manager",3,p())
        self.assertRaises(ValueError,core.next_status,"start","Project Manager",3,p())
        self.assertEqual(core.next_status("submit","Client",1,p(status="Draft",pm_id=None)),"Ready for Review")
