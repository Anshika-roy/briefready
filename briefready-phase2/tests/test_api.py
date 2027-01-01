"""Needs an EMPTY throwaway PostgreSQL database in TEST_DATABASE_URL. It drops all tables."""
import os, pytest
url=os.getenv("TEST_DATABASE_URL")
if not url: pytest.skip("TEST_DATABASE_URL not set",allow_module_level=True)
os.environ.update(DATABASE_URL=url,JWT_SECRET="x"*40)
from fastapi.testclient import TestClient
from app.main import app
from app.db import *
from app import core

def test_lifecycle_and_isolation():
    Base.metadata.drop_all(engine); Base.metadata.create_all(engine)
    with Session() as s:
        for r in core.PERMS: s.add(Role(name=r))
        s.flush()
        for n,r in [("a","Admin"),("c","Client"),("o","Client"),("m","Project Manager")]:
            s.add(User(email=n,name=n,role=r,password=core.hash_password("password123")))
        s.commit()
        pm=s.query(User).filter_by(email="m").one().id
    c=TestClient(app)
    def H(n): return {"Authorization":"Bearer "+c.post("/api/auth/login",json={"email":n,"password":"password123"}).json()["token"]}
    pid=c.post("/api/projects",headers=H("c"),json={"name":"T","desc":"shop"}).json()["id"][3:]
    u=f"/api/projects/{pid}"
    assert c.get(u,headers=H("o")).status_code==404
    assert c.get(u,headers=H("m")).status_code==404
    assert c.post(u+"/submit",headers=H("c"),json={}).status_code==200
    assert c.put(u+"/assignment",headers=H("c"),json={"kind":"pm","user_id":pm}).status_code==403
    assert c.put(u+"/assignment",headers=H("a"),json={"kind":"pm","user_id":pm}).status_code==200
    assert c.post(u+"/accept",headers=H("m"),json={}).json()["status"]=="Approved"
    assert len(c.get(u,headers=H("c")).json()["history"])==4
